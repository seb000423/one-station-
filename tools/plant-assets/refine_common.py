"""Shared mesh, Draco and deterministic AO helpers for Blender 4.5."""
import ctypes as ct
import json
import struct
import zlib
from math import radians

import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from io_scene_gltf2.io.com.draco import dll_path

DRACO = 'KHR_draco_mesh_compression'
dll = ct.CDLL(str(dll_path()))
# Blender's bundled glTF codec. Keep the source coordinate system throughout.
ptr, uint, size, string = ct.c_void_p, ct.c_uint32, ct.c_size_t, ct.c_char_p


def bind(name, result, *args):
    func = getattr(dll, name)
    func.restype, func.argtypes = result, args


bind('decoderCreate', ptr)
bind('decoderRelease', None, ptr)
bind('decoderDecode', ct.c_bool, ptr, ptr, size)
bind('decoderReadIndices', ct.c_bool, ptr, size)
bind('decoderCopyIndices', None, ptr, ptr)
bind('decoderReadAttribute', ct.c_bool, ptr, uint, size, string)
bind('decoderCopyAttribute', None, ptr, uint, ptr)
bind('decoderGetVertexCount', uint, ptr)
bind('decoderGetIndexCount', uint, ptr)
bind('encoderCreate', ptr, uint)
bind('encoderRelease', None, ptr)
bind('encoderSetIndices', None, ptr, size, uint, ptr)
bind('encoderSetAttribute', uint, ptr, string, size, string, ptr, ct.c_bool)
bind('encoderSetCompressionLevel', None, ptr, uint)
bind('encoderSetQuantizationBits', None, ptr, uint, uint, uint, uint, uint)
bind('encoderEncode', ct.c_bool, ptr, ct.c_uint8)
bind('encoderGetByteLength', ct.c_uint64, ptr)
bind('encoderGetEncodedVertexCount', uint, ptr)
bind('encoderGetEncodedIndexCount', uint, ptr)
bind('encoderCopy', None, ptr, ptr)


def read(data):
    length = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+length])
    binary = data[28+length:]
    views = [binary[v['byteOffset']:v['byteOffset']+v['byteLength']] for v in doc['bufferViews']]
    return doc, views


def decode(doc, views, i):
    prim = doc['meshes'][i]['primitives'][0]
    ext = prim['extensions'][DRACO]
    data = views[ext['bufferView']]
    handle = dll.decoderCreate()
    try:
        assert dll.decoderDecode(handle, data, len(data))
        faces = np.empty((dll.decoderGetIndexCount(handle)//3, 3), np.uint32)
        assert dll.decoderReadIndices(handle, 5125)
        dll.decoderCopyIndices(handle, faces.ctypes.data)
        attrs = {}
        for name, index in ext['attributes'].items():
            kind = doc['accessors'][prim['attributes'][name]]['type']
            values = np.empty((dll.decoderGetVertexCount(handle), int(kind[-1])), np.float32)
            assert dll.decoderReadAttribute(handle, index, 5126, kind.encode())
            dll.decoderCopyAttribute(handle, index, values.ctypes.data)
            attrs[name] = values
        return attrs, faces
    finally:
        dll.decoderRelease(handle)


def weld(attrs, faces, tolerance=.0002):
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in attrs['POSITION']]
    for tri in faces:
        bm.faces.new([verts[j] for j in tri])
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=tolerance)
    bm.normal_update()
    return bm


def components(bm):
    for v in bm.verts:
        v.tag = False
    for v in bm.verts:
        if v.tag:
            continue
        part = [v]
        v.tag = True
        for u in part:
            for edge in u.link_edges:
                other = edge.other_vert(u)
                if not other.tag:
                    other.tag = True
                    part.append(other)
        yield part


SIZE = 1024


def part_faces(bm, part):
    members = set(part)
    return [f for f in bm.faces if f.verts[0] in members]


def surface(faces):
    return BVHTree.FromPolygons([v.co for f in faces for v in f.verts],
                                np.arange(3*len(faces)).reshape(-1, 3).tolist(), all_triangles=True)


def height(tree, p):
    hit = tree.ray_cast((p[0], p[1], 1), (0, 0, -1))[0]
    return None if hit is None else hit.z


def overlaps(uv):
    # Sweep bounding boxes, then test all six separating axes. Shared
    # vertices and edges are legal, positive intersection area is not.
    low, high = uv.min(1), uv.max(1)
    order = low[:, 0].argsort()
    starts = low[order, 0]
    stop = np.searchsorted(starts, high[order, 0])
    counts = np.maximum(0, stop-np.arange(len(stop))-1)
    a = np.repeat(order, counts)
    b = order[np.arange(len(a))+np.repeat(stop-counts.cumsum(), counts)]
    mask = (low[a, 1] < high[b, 1]) & (low[b, 1] < high[a, 1])
    a, b = a[mask], b[mask]
    for flip in (False, True):
        p, q = (uv[b], uv[a]) if flip else (uv[a], uv[b])
        for k in range(3):
            x, y = (p[:, k-1]-p[:, k]).T
            axis = np.stack([-y, x], axis=1)
            r = np.einsum('ijk,ik->ij', q-p[:, k:k+1], axis)
            side = np.einsum('ij,ij->i', p[:, k-2]-p[:, k], axis)
            valid = np.where(side > 0, r.max(1) > 1e-15, r.min(1) < -1e-15)
            a, b, p, q = a[valid], b[valid], p[valid], q[valid]
    return a, b


def charts(meshes, group, split):
    # Grow connected islands in a common tangent plane. Use an integer
    # rectangle per island so even thin bevels get their own texels.
    islands = []
    for i in group:
        bm = meshes[i]
        for f in bm.faces:
            f.tag = False
            if (i, f.index) in split:
                islands.append((i, [f.index], np.array([[[0., 0.], [1., 0.], [0., 1.]]])*.03, np.array([.03, .03])))
                f.tag = True
        for seed in sorted(bm.faces, key=lambda f: -f.calc_area()):
            if seed.tag:
                continue
            normal = seed.normal
            seed.tag = True
            faces = [seed]
            for f in faces:
                for e in f.edges:
                    if e.is_contiguous:
                        for g in e.link_faces:
                            if not g.tag and g.normal.dot(normal) > .62:
                                faces.append(g)
                                g.tag = True
            u = max(seed.edges, key=lambda e: e.calc_length())
            axis = (u.verts[1].co-u.verts[0].co).normalized()
            xyz = np.array([[v.co for v in f.verts] for f in faces])
            uv = xyz @ np.array([axis, normal.cross(axis)]).T
            uv -= uv.min(axis=(0, 1))
            extent = uv.max(axis=(0, 1))
            if extent[0] > extent[1]:
                uv = uv[:, :, ::-1]
                extent = extent[::-1]
            islands.append((i, [f.index for f in faces], uv, extent))
    return sorted(islands, key=lambda t: -t[3][1])


def atlas(meshes, group, split=(), pad=5, snap=False):
    # Isolate folds and T-junctions before quantization.
    split = set(split)
    for _ in range(32):
        coords, labels = layout_uv(meshes, group, split, pad)
        old = len(split)
        for i, uv in coords.items():
            # Test the projected chart and a grid slightly coarser than Draco.
            if snap:
                # Snap to a subgrid of the encoder's per-mesh quantization range.
                origin = uv.min((0, 1)).astype(np.float32)
                scale = np.float32((uv.max((0, 1)).astype(np.float32)-origin).max()/1048575)
                uv[:] = origin+np.rint((uv-origin)/scale).astype(np.float32)*scale
            for grid in ([uv] if snap else [uv, (uv*65535).round()/65535]):
                a, b = overlaps(grid)
                split.update((i, j) for j in np.concatenate((a, b)))
                flat = abs(np.linalg.det(grid[:, 1:]-grid[:, :1])) < (1e-11 if snap else 1e-12)
                split.update((i, j) for j in np.flatnonzero(flat))
        if len(split) == old:
            return coords, labels
    raise ValueError('Unable to isolate UV folds')


def layout_uv(meshes, group, split, pad):
    islands = charts(meshes, group, split)
    extents = np.array([c[3] for c in islands])
    for density in range(150, 0, -1):
        dims = np.maximum(1 if pad < 5 else 2, np.ceil(extents*density).astype(int))
        x = y = row = 0
        layout = []
        for w, h in dims:
            if x+w+pad > SIZE:
                x, y, row = 0, y+row, 0
            if y+h+pad > SIZE or w+pad > SIZE:
                break
            layout.append((x, y, w+pad, h+pad))
            row = max(row, h+pad)
            x += w+pad
        else:
            break
    assert len(layout) == len(islands)
    print('AO islands', len(layout), 'pixels/m', density, flush=True)
    coords = {i: np.empty((len(meshes[i].faces), 3, 2)) for i in group}
    labels = np.zeros((SIZE, SIZE), np.int32)
    for label, ((i, ids, uv, extent), rect) in enumerate(zip(islands, layout), 1):
        x, y, w, h = rect
        labels[y:y+h, x:x+w] = label
        coords[i][ids] = (uv/np.maximum(extent, 1e-12)*(w-pad, h-pad)+(x+pad/2, y+pad/2))/SIZE
    return coords, labels


def raster(receivers, coords, points, normals):
    for f in receivers:
        uv = coords[f.index]*SIZE-.5
        a, b, c = uv
        u, v = b-a, c-a
        det = u[0]*v[1]-u[1]*v[0]
        if abs(det) < 1e-10:
            continue
        x0, y0 = np.ceil(uv.min(0)-1e-6).astype(int)
        x1, y1 = np.floor(uv.max(0)+1e-6).astype(int)
        y, x = np.mgrid[y0:y1+1, x0:x1+1]
        s = ((x-a[0])*v[1]-(y-a[1])*v[0])/det
        t = ((y-a[1])*u[0]-(x-a[0])*u[1])/det
        inside = (s >= -1e-6) & (t >= -1e-6) & (s+t <= 1.000001)
        p, q, r = np.array([vert.co for vert in f.verts])
        key = y[inside], x[inside]
        points[key] = p+s[inside, None]*(q-p)+t[inside, None]*(r-p)
        normals[key] = f.normal


def bake(meshes, coords, labels, passes, floor):
    # Cosine-weighted, short-range AO in linear space. Compute visibility
    # separately for each moving assembly, writing into one packed image.
    image = np.zeros((SIZE, SIZE), np.uint8)
    rng = np.random.default_rng(147)
    for receivers, occluders in passes:
        points = np.zeros((SIZE, SIZE, 3), np.float32)
        normals = np.zeros_like(points)
        level = floor(receivers) if callable(floor) else floor
        verts = [(-20, level, -20), (-20, level, 20), (20, level, 20), (20, level, -20)]
        faces = [(0, 1, 2), (0, 2, 3)]
        for i, targets in receivers.items():
            raster(targets, coords[i], points, normals)
        for i, blockers in occluders.items():
            bm = meshes[i]
            start = len(verts)
            verts.extend(v.co for v in bm.verts)
            faces.extend(tuple(start+v.index for v in f.verts) for f in blockers)
        tree = BVHTree.FromPolygons(verts, faces, all_triangles=True)
        y, x = np.nonzero(np.any(normals, axis=2))
        n = normals[y, x]
        p = points[y, x]+.001*n
        u = np.cross(n, np.where(abs(n[:, :1]) < .8, [1, 0, 0], [0, 1, 0]))
        u /= np.linalg.norm(u, axis=1, keepdims=True)
        v = np.cross(n, u)
        angle = rng.random((len(p), 1))*2*np.pi
        strength = np.zeros(len(p))
        samples = 24
        origins = p.tolist()
        for k in range(samples):
            r = (k+.5)/samples
            angle += 2.39996323
            rays = n*np.sqrt(1-r)+(u*np.cos(angle)+v*np.sin(angle))*np.sqrt(r)
            distances = (tree.ray_cast(o, d, .32)[3] for o, d in zip(origins, rays.tolist()))
            strength += np.fromiter((0 if d is None else 1-d/.32 for d in distances), float)
        image[y, x] = np.maximum(89, np.rint(255*(1-.74*strength/samples)))
        if receivers is occluders:
            print('Isolated shell', next(iter(receivers)), 'texels', len(y), 'min', image[y, x].min())
    # Filter and dilate only within the island's own rectangle.
    for step in range(5):
        total = np.zeros_like(image, dtype=np.float32)
        count = np.zeros_like(total)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                near = np.roll(image, (dy, dx), (0, 1))
                valid = (near != 0) & (labels == np.roll(labels, (dy, dx), (0, 1)))
                total += near*valid
                count += valid
        mask = (count > 0) & ((image == 0) | (step == 0))
        image[mask] = np.rint(total[mask]/count[mask])
    image[image == 0] = 255
    return (np.maximum(18, np.rint(image/5))*5).astype(np.uint8)


def png(image):
    def chunk(tag, data):
        return struct.pack('>I', len(data))+tag+data+struct.pack('>I', zlib.crc32(tag+data))
    rows = b''.join(b'\0'+row.repeat(3).tobytes() for row in image)
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', SIZE, SIZE, 8, 2, 0, 0, 0))
            +chunk(b'IDAT', zlib.compress(rows, 9))+chunk(b'IEND', b''))



def vertex_data(bm, uv):
    # Area-weighted split normals. Keep sharp seams, smooth through bevels.
    normals = {}
    for v in bm.verts:
        pending = list(v.link_faces)
        while pending:
            fan = [pending.pop()]
            for f in fan:
                for e in f.edges:
                    if v in e.verts and e.is_contiguous and e.calc_face_angle(3.14) < radians(50):
                        for g in e.link_faces:
                            if g in pending:
                                fan.append(g)
                                pending.remove(g)
            normal = sum((f.normal*f.calc_area() for f in fan), Vector()).normalized()
            for f in fan:
                normals[v.index, f.index] = normal
    unique = {}
    indices = []
    for f, tri in zip(bm.faces, uv):
        for v, coord in zip(f.verts, tri):
            key = (*v.co, *normals[v.index, f.index], *coord)
            indices.append(unique.setdefault(key, len(unique)))
    data = np.asarray(list(unique), np.float32)
    return {'POSITION': data[:, :3].copy(), 'NORMAL': data[:, 3:6].copy(),
            'TEXCOORD_0': data[:, 6:].copy(), 'TEXCOORD_1': data[:, 6:].copy()}, np.array(indices, np.uint32)


def encode(doc, views, i, attrs, indices, bits=16, uv_bits=18, normal_bits=10):
    prim = doc['meshes'][i]['primitives'][0]
    ext = prim['extensions'][DRACO]
    handle = dll.encoderCreate(len(attrs['POSITION']))
    try:
        for name, values in attrs.items():
            kind = 'VEC%d' % values.shape[1]
            ext['attributes'][name] = dll.encoderSetAttribute(
                handle, name.encode(), 5126, kind.encode(), values.ctypes.data, False)
        dll.encoderSetIndices(handle, 5125, indices.size, indices.ctypes.data)
        dll.encoderSetCompressionLevel(handle, 7)
        dll.encoderSetQuantizationBits(handle, bits, normal_bits, uv_bits, 8, 18)
        assert dll.encoderEncode(handle, 0)
        buf = ct.create_string_buffer(dll.encoderGetByteLength(handle))
        dll.encoderCopy(handle, buf)
        views[ext['bufferView']] = buf.raw
        count = dll.encoderGetEncodedVertexCount(handle)
        doc['accessors'][prim['indices']].update(count=dll.encoderGetEncodedIndexCount(handle),
                                                componentType=5123 if count < 65535 else 5125)
        for name, values in attrs.items():
            if name not in prim['attributes']:
                prim['attributes'][name] = len(doc['accessors'])
                doc['accessors'].append(dict(type='VEC%d' % values.shape[1], componentType=5126))
            acc = doc['accessors'][prim['attributes'][name]]
            acc.update(count=count)
            if name == 'POSITION':
                acc.update(min=values.min(0).tolist(), max=values.max(0).tolist())
    finally:
        dll.encoderRelease(handle)


def pack(doc, views):
    binary = bytearray()
    doc['bufferViews'] = []
    for data in views:
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(data)))
        binary.extend(data)
        binary.extend(bytes(-len(data) % 4))
    doc['buffers'][0]['byteLength'] = len(binary)
    data = json.dumps(doc, separators=(',', ':'), allow_nan=False).encode()
    data += b' '*(-len(data) % 4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28+len(data)+len(binary), len(data), b'JSON')
            +data+struct.pack('<I4s', len(binary), b'BIN\0')+binary)


def sample_surface(item, rng):
    attrs, faces = item
    vertices = attrs['POSITION']
    tree = BVHTree.FromPolygons(vertices.tolist(), faces.tolist(), all_triangles=True)
    a, b, c = vertices[faces].astype(float).transpose(1, 0, 2)
    ab, ac = b-a, c-a
    areas = np.linalg.norm(np.cross(ab, ac), axis=1)*.5
    # Include every corner and centroid, plus uniform area-weighted samples.
    ids = rng.choice(len(faces), 20000, p=areas/areas.sum())
    uv = rng.random((len(ids), 2))
    fold = uv.sum(1) > 1
    uv[fold] = 1-uv[fold]
    points = a[ids]+ab[ids]*uv[:, :1]+ac[ids]*uv[:, 1:]
    return tree, areas.sum(), np.vstack((vertices[np.unique(faces)], (a+b+c)/3, points))


def max_distance(points, tree, cut=()):
    maximum = 0
    for point in points.tolist():
        distance = tree.find_nearest(point)[3]
        if distance <= maximum:
            continue
        # Only the original hardware behind the cut line may disappear.
        if cut and any((z := height(t, point)) is not None and point[2] >= z-.0004 for t in cut):
            continue
        maximum = distance
    return maximum*1000


def triangulate(bm, rebuild=False):
    # Bevel returns faces in allocator-dependent order. Canonicalize
    # polygon order and starting corners before tessellation and packing.
    if rebuild:
        verts = list(bm.verts)
        verts.sort(key=lambda v: tuple(v.co))
        for j, v in enumerate(verts):
            v.index = j
    else:
        bm.verts.index_update()
    polys = []
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        k = ids.index(min(ids))
        polys.append(ids[k:]+ids[:k])
    if rebuild:
        coords = [v.co.copy() for v in verts]
        bm.clear()
        verts = [bm.verts.new(co) for co in coords]
    else:
        verts = list(bm.verts)
        bmesh.ops.delete(bm, geom=list(bm.faces), context='FACES_ONLY')
    for ids in sorted(polys):
        bm.faces.new([verts[j] for j in ids])
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY')


def png_pixels(blob):
    length = struct.unpack_from('>I', blob, 33)[0]
    rows = np.frombuffer(zlib.decompress(blob[41:41+length]), np.uint8).reshape(SIZE, SIZE*3+1)
    pixels = rows[:, 1:].reshape(SIZE, SIZE, 3)
    assert not rows[:, 0].any() and (pixels == pixels[:, :, :1]).all()
    return pixels

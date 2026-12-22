"""Run in Blender 4.5 background mode with -- source.glb output.glb."""
import ctypes as ct
import json
import os
from pathlib import Path
import struct
import sys
import traceback
import zlib
from copy import deepcopy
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


DOOR = (8, 11)
BUTTON = 15
SIDE = range(7)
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


def round_shell(bm, part):
    # Repeat each angular sector three times, preserving the profile, winding
    # and open boundaries, including the return on the lip of the door.
    center = next(v for v in part if len(v.link_edges) == 32)
    origin = center.co.xy
    columns = {}
    for v in part:
        if v != center:
            d = v.co.xy - origin
            columns[v] = round(np.arctan2(d.y, d.x)*16/np.pi) % 32
    rings = {}
    for v, col in columns.items():
        radius = (v.co.xy-origin).length
        key = next((k for k in rings if abs(k[0]-radius)<.003 and abs(k[1]-v.co.z)<.003),
                   (radius, v.co.z))
        rings.setdefault(key, []).append(v)
    assert all(len(r) == 32 for r in rings.values())
    lookup = {center: [center]*96}
    for ring in rings.values():
        if len(part)==289 and (ring[0].co.xy-origin).length > 1.12:
            for v in ring:
                del columns[v]
            continue
        radius = np.mean([(v.co.xy-origin).length for v in ring])
        z = np.mean([v.co.z for v in ring])
        points = [bm.verts.new((origin.x+radius*np.cos(t), origin.y+radius*np.sin(t), z))
                  for t in np.arange(96)*np.pi/48]
        for v in ring:
            lookup[v] = points
    for f in part_faces(bm, part):
        if not any(v in columns for v in f.verts):
            continue
        a, b = sorted({round(np.arctan2(v.co.y-origin.y, v.co.x-origin.x)*16/np.pi) % 32
                       for v in f.verts if v != center})
        if b-a > 1:
            a, b = b, a
        for step in range(3):
            tri = [lookup[v][(3*a+step+(columns.get(v) == b)) % 96] if v in lookup else v for v in f.verts]
            if sum(v in lookup for v in f.verts) == 1 and step != (0 if a in [columns.get(v) for v in f.verts] else 2):
                continue
            bm.faces.new(tri)
    bmesh.ops.delete(bm, geom=list(columns), context='VERTS')
    bm.normal_update()
    return next(p for p in components(bm) if center in p)


def trim(bm, part, trees):
    # Clip only the hardware. The shell itself is a single skin.
    def distance(p):
        depths = [h for tree in trees if (h := height(tree, p)) is not None]
        return p.z-min(depths)+.00035 if depths else -1

    def clip(points):
        ds = [distance(p) for p in points]
        # Split long edges where a straight cut could cross the curved skin.
        if max(ds) < 0 and all(distance((a+b)/2) < 0 for a, b in zip(points, points[1:]+points[:1])):
            result.append(points)
            return
        if min(ds) >= 0:
            return
        lengths = [(points[k].xy-points[k-1].xy).length for k in range(3)]
        if max(lengths) > .035:
            k = lengths.index(max(lengths))
            a, b, c = points[k-1], points[k], points[k-2]
            mid = (a+b)/2
            clip([a, mid, c])
            clip([mid, b, c])
            return
        poly = []
        for k, p in enumerate(points):
            if (ds[k-1] < 0) != (ds[k] < 0):
                lo, hi = points[k-1], p
                if ds[k] < 0:
                    lo, hi = hi, lo
                for _ in range(16):
                    mid = (lo+hi)/2
                    if distance(mid) < 0:
                        lo = mid
                    else:
                        hi = mid
                poly.append(lo)
            if ds[k] < 0:
                poly.append(p)
        for j in range(2, len(poly)):
            result.append([poly[0], poly[j-1], poly[j]])

    result = []
    for f in part_faces(bm, part):
        clip([v.co.copy() for v in f.verts])
    bmesh.ops.delete(bm, geom=part, context='VERTS')
    verts = []
    for tri in result:
        verts.extend(bm.verts.new(p) for p in tri)
        bm.faces.new(verts[-3:])
    bmesh.ops.remove_doubles(bm, verts=verts, dist=.00002)


def bevel(bm):
    # Work on manifold corners only. Leave very thin sheet and open rims alone.
    bm.normal_update()
    for part in list(components(bm)):
        if len(part) > 100:
            continue
        edges = list(dict.fromkeys(e for v in part for e in v.link_edges))
        # Never dissolve a frame, a concave solid or an open sheet. A
        # BMesh polygon has no inner loops, so tessellation would cap holes.
        if any(not e.is_contiguous for e in edges):
            continue
        if len(part)-len(edges)+len(edges)*2//3 != 2:
            continue
        angles = [e.calc_face_angle_signed() for e in edges]
        if min(angles) < -radians(1) and max(angles) > radians(1):
            continue
        width = min(.004, min(e.calc_length() for e in edges)*.24)
        if width < .003:
            continue
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(1), verts=part, edges=edges)
        bm.normal_update()
        sharp = [e for e in edges if e.is_valid and e.is_manifold and e.calc_face_angle() > radians(40)]
        if sharp:
            bmesh.ops.bevel(bm, geom=sharp, offset=width, segments=2, clamp_overlap=True,
                            affect='EDGES', profile=.5)
    # Bevel returns faces in allocator-dependent order. Canonicalize
    # polygon order and starting corners before tessellation and packing.
    bm.verts.index_update()
    polys = []
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        k = ids.index(min(ids))
        polys.append(ids[k:]+ids[:k])
    verts = list(bm.verts)
    bmesh.ops.delete(bm, geom=list(bm.faces), context='FACES_ONLY')
    for ids in sorted(polys):
        bm.faces.new([verts[j] for j in ids])
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY')
    bmesh.ops.dissolve_degenerate(bm, edges=list(bm.edges), dist=.00013)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-10], context='FACES')
    bm.normal_update()


def prepare(raw):
    meshes = [weld(*item) for item in raw[:BUTTON]]
    door = meshes[11]
    parts = list(components(door))
    dome = max(parts, key=len)
    original = surface(part_faces(door, dome))
    shell = round_shell(door, dome)
    trees = original, surface(part_faces(door, shell))
    for part in parts:
        if part is not dome and len(part) != 24:  # leave perimeter latches intact
            trim(door, part, trees)
    for part in list(components(meshes[8])):
        trim(meshes[8], part, trees)
    body = meshes[10]
    round_shell(body, next(p for p in components(body) if len(p) == 129 and min(v.co.z for v in p) < -2))
    for i, bm in enumerate(meshes):
        if i not in DOOR:
            bevel(bm)
        bm.normal_update()
        bm.verts.index_update()
        bm.faces.index_update()
    return meshes, original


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
            if (i, f.index) in split or (i == 8 and f.calc_area() < .01) or (i == 11 and f.calc_area() < .00001):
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


def atlas(meshes, group):
    # Isolate folds and T-junctions before quantization.
    split = set()
    for _ in range(8):
        coords, labels = layout_uv(meshes, group, split)
        old = len(split)
        for i, uv in coords.items():
            # Test the projected chart and a grid slightly coarser than Draco.
            for grid in [uv, (uv*65535).round()/65535]:
                a, b = overlaps(grid)
                split.update((i, j) for j in np.concatenate((a, b)))
                flat = abs(np.linalg.det(grid[:, 1:]-grid[:, :1])) < 1e-12
                split.update((i, j) for j in np.flatnonzero(flat))
        if len(split) == old:
            return coords, labels
    raise ValueError('Unable to isolate UV folds')


def layout_uv(meshes, group, split):
    islands = charts(meshes, group, split)
    extents = np.array([c[3] for c in islands])
    for density in range(150, 0, -1):
        dims = np.maximum(2, np.ceil(extents*density).astype(int))
        x = y = row = 0
        layout = []
        for w, h in dims:
            if x+w+5 > SIZE:
                x, y, row = 0, y+row, 0
            if y+h+5 > SIZE or w+5 > SIZE:
                break
            layout.append((x, y, w+5, h+5))
            row = max(row, h+5)
            x += w+5
        else:
            break
    assert len(layout) == len(islands)
    print('AO islands', len(layout), 'pixels/m', density, flush=True)
    coords = {i: np.empty((len(meshes[i].faces), 3, 2)) for i in group}
    labels = np.zeros((SIZE, SIZE), np.int32)
    for label, ((i, ids, uv, extent), rect) in enumerate(zip(islands, layout), 1):
        x, y, w, h = rect
        labels[y:y+h, x:x+w] = label
        coords[i][ids] = (uv/np.maximum(extent, 1e-12)*(w-5, h-5)+(x+2.5, y+2.5))/SIZE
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


def visibility_passes(meshes, groups):
    # A single double-sided skin uses the same texels on both sides.
    # Isolate its receivers AND occluders, retaining the skin as an
    # occluder of external hardware in the regular pass.
    for group in groups:
        receivers = {i: meshes[i].faces for i in group}
        occluders = {i: meshes[i].faces for i in (range(1, 7) if group == [6] else group)}
        for i in (10, 11):
            if i not in group:
                continue
            bm = meshes[i]
            shell = max(components(bm), key=len)
            assert len(shell) == (385 if i == 10 else 609)
            skin = part_faces(bm, shell)
            isolated = {i: skin}
            yield isolated, isolated
            members = set(skin)
            receivers[i] = [f for f in bm.faces if f not in members]
        yield receivers, occluders


def bake(meshes, coords, labels, groups, floor):
    # Cosine-weighted, short-range AO in linear space. Compute visibility
    # separately for each moving assembly, writing into one packed image.
    image = np.zeros((SIZE, SIZE), np.uint8)
    rng = np.random.default_rng(147)
    for receivers, occluders in visibility_passes(meshes, groups):
        points = np.zeros((SIZE, SIZE, 3), np.float32)
        normals = np.zeros_like(points)
        verts = [(-20, floor, -20), (-20, floor, 20), (20, floor, 20), (20, floor, -20)]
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


def encode(doc, views, i, attrs, indices):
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
        dll.encoderSetQuantizationBits(handle, 16, 10, 18, 8, 18)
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
                doc['accessors'].append(dict(type='VEC2', componentType=5126))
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


def build(source, buffers, meshes):
    doc, views = deepcopy(source), buffers.copy()
    mapped = {}
    body = [i for i in range(7, BUTTON) if i not in DOOR]
    for name, groups, floor in [('Furnace', [body, DOOR], 0), ('Side', [[0, 1, 2, 3, 4, 5], [6]], -.018981)]:
        coords, labels = atlas(meshes, [i for group in groups for i in group])
        for i, uv in coords.items():
            encode(doc, views, i, *vertex_data(meshes[i], uv))
            prim = doc['meshes'][i]['primitives'][0]
            mat = prim['material']
            if (name, mat) not in mapped:
                index = mat
                if mat in mapped.values():
                    index = len(doc['materials'])
                    doc['materials'].append(deepcopy(source['materials'][mat]))
                mapped[name, mat] = index
                doc['materials'][index]['occlusionTexture'] = dict(index=len(doc['textures']), texCoord=1)
            prim['material'] = mapped[name, mat]
        image = bake(meshes, coords, labels, groups, floor)
        doc['textures'].append(dict(sampler=0, source=len(doc['images'])))
        doc['images'].append(dict(name=name+' AO', mimeType='image/png', bufferView=len(views)))
        views.append(png(image))
        print(name, 'PNG bytes', len(views[-1]), flush=True)
    return pack(doc, views)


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


def check_surfaces(raw, decoded, original):
    rng = np.random.default_rng(147)
    shells = []
    for data in (raw, decoded):
        door = weld(*data[11], tolerance=.000001)
        dome = max(components(door), key=len)
        faces = part_faces(door, dome)
        shells.append((surface(faces), sum(f.calc_area() for f in faces)))
    print('mesh  area m2 (old/new)  change %  max mm (new->old / old->new)')
    for i, (before, after) in enumerate(zip(raw, decoded)):
        old, a, p = sample_surface(before, rng)
        new, b, q = sample_surface(after, rng)
        forward = max_distance(q, old)
        if i == 11:
            # Only the two white hardware pieces are cut. Test every
            # dome and latch sample without any clipping exemption.
            bm = weld(*before)
            fixed = {tuple(v.co) for part in components(bm) if len(part) in (24, 289) for v in part}
            attrs, faces = before
            keep = np.array([tuple(v) in fixed for v in attrs['POSITION']])[faces[:, 0]]
            _, _, intact = sample_surface((attrs, faces[keep]), rng)
            reverse = max(max_distance(intact, new), max_distance(p, new, (original, shells[1][0])))
        elif i == 8:
            reverse = max_distance(p, new, (original, shells[1][0]))
        else:
            reverse = max_distance(p, new)
        change = 100*(b/a-1)
        print(f'{i:2}  {a:.4f} -> {b:.4f}  {change:+.3f}  {forward:.3f} / {reverse:.3f}')
        assert forward <= 8 and reverse <= 8, f'Mesh {i} exceeds surface tolerance'
        if i != 8:  # mesh 8 consists entirely of trimmed door hardware
            assert abs(change) <= 2, f'Mesh {i} exceeds area tolerance'
    dome_change = 100*(shells[1][1]/shells[0][1]-1)
    print(f'Dome area change {dome_change:+.3f}%')
    assert abs(dome_change) <= 2


def bounds(doc, decoded, node):
    def collect(j):
        item = doc['nodes'][j]
        assert not any(k in item for k in ('scale', 'rotation', 'matrix'))
        if 'mesh' in item:
            return decoded[item['mesh']][0]['POSITION']
        return np.vstack([collect(c)+doc['nodes'][c].get('translation', [0]*3) for c in item['children']])
    points = collect(node)
    return np.concatenate((points.min(0), points.max(0)))


def check_door(decoded, original, raw):
    inside = outside = tested = 0
    for i in DOOR:
        attrs, faces = decoded[i]
        # Classify by connected geometry after joining normal/UV seams.
        bm = weld(attrs, faces, tolerance=.000001)
        parts = list(components(bm))
        if i == 11:
            parts.remove(max(parts, key=len))
            parts = [p for p in parts if min(v.co.z for v in p) < -.16]
        hardware = {tuple(v.co) for p in parts for v in p}
        print('hardware', i, 'parts', len(parts), 'positions', len(hardware))
        assert len(parts) == (8 if i == 8 else 2)
        for pos in hardware:
            depth = height(original, pos)
            if depth is None:
                outside += 1
            else:
                tested += 1
                inside += pos[2]-depth > .0005
        # Each external piece must retain its frontmost point.
        for p in components(weld(*raw[i])):
            front = min(p, key=lambda v: v.co.z)
            if i == 11 and len(p) in (24, 289):
                continue
            assert min((Vector(q)-front.co).length for q in hardware) < .0005
    print('door tested', tested, 'outside', outside, 'protruding', inside)
    assert tested and not inside


def verify(source, buffers, raw, data, original):
    doc, views = read(data)
    assert source['nodes'] == doc['nodes'] and source['scenes'] == doc['scenes']
    assert [n['extras']['open'] for n in doc['nodes'] if n['name'] == 'door'] == [-95]*4
    print('nodes identical', len(doc['nodes']), 'including mesh references, children, TRS, extras')
    decoded = [decode(doc, views, i) for i in range(16)]
    for j, node in enumerate(doc['nodes']):
        if node['name'].startswith('P_') or node['name'] == 'door':
            delta = 1000*(bounds(doc, decoded, j)-bounds(source, raw, j))
            print(j, node['name'], 'delta mm', delta.round(4))
            assert abs(delta).max() <= 2
    total = sum(len(f) for a, f in decoded[7:])
    print('triangles', total, 'bytes', len(data))
    assert total <= 45000 and len(data) <= 1500000
    check_door(decoded, original, raw)
    check_surfaces(raw, decoded, original)
    for i, (attrs, faces) in enumerate(decoded):
        old = source['meshes'][i]['primitives'][0]
        new = doc['meshes'][i]['primitives'][0]
        mat = doc['materials'][new['material']].copy()
        if i != BUTTON:
            ao = mat.pop('occlusionTexture')
            assert ao == dict(index=4 if i in SIDE else 3, texCoord=1)
            assert np.array_equal(attrs['TEXCOORD_0'], attrs['TEXCOORD_1'])
            assert np.allclose(np.linalg.norm(attrs['NORMAL'], axis=1), 1, atol=.001)
        else:
            assert new == old and np.array_equal(attrs['TEXCOORD_0'], raw[i][0]['TEXCOORD_0'])
            assert views[new['extensions'][DRACO]['bufferView']] == buffers[old['extensions'][DRACO]['bufferView']]
        assert mat == source['materials'][old['material']]
    assert views[:3] == buffers[:3] and doc['images'][:3] == source['images']
    assert doc['textures'][:3] == source['textures'] and doc['samplers'] == source['samplers']
    print('materials, button UV and 3 textures identical')
    for group, img in zip((range(7, BUTTON), SIDE), doc['images'][3:]):
        uv = np.vstack([decoded[i][0]['TEXCOORD_0'][decoded[i][1]] for i in group]).astype(float)
        assert uv.min() >= 0 and uv.max() <= 1
        assert not len(overlaps(uv)[0]) and (abs(np.linalg.det(uv[:, 1:]-uv[:, :1])) > 1e-12).all()
        blob = views[img['bufferView']]
        length = struct.unpack_from('>I', blob, 33)[0]
        rows = np.frombuffer(zlib.decompress(blob[41:41+length]), np.uint8).reshape(SIZE, SIZE*3+1)
        pixels = rows[:, 1:].reshape(SIZE, SIZE, 3)
        assert not rows[:, 0].any() and (pixels == pixels[:, :, :1]).all()
        print(img['name'], SIZE, 'UV overlaps 0, min', pixels.min(), 'max', pixels.max())
        assert 89 <= pixels.min() < pixels.max() == 255


def main():
    src, dst = map(Path, sys.argv[sys.argv.index('--')+1:])
    assert src.resolve() != dst.resolve()
    doc, views = read(src.read_bytes())
    raw = [decode(doc, views, i) for i in range(16)]
    meshes, original = prepare(raw)
    data = build(doc, views, meshes)
    verify(doc, views, raw, data, original)
    dst.write_bytes(data)
    print('PASS', dst)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)


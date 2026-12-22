"""blender -b --factory-startup --python tools/plant-assets/refine-movers.py -- INPUT_DIR OUTPUT_DIR [model ...]
INPUT_DIR contains the two export-movers.cjs files. autopaste always comes from the repository.
"""
import os
from pathlib import Path
import sys
import traceback
from copy import deepcopy
from math import cos, pi, radians

import bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_common import (DRACO, atlas, bake, components, decode, encode, max_distance,
                           overlaps, pack, png, png_pixels, read, sample_surface, triangulate, vertex_data, weld)

PLANT = Path(__file__).resolve().parents[2]/'assets/models/plant'
LIMITS = {'forklift': 800000, 'cart': 500000, 'autopaste': 3500000}
PLAIN = {'glass', 'lens', 'glowA', 'estop', 'estopBase', 'c12'}


def unpack(doc, views):
    def accessor(j):
        a = doc['accessors'][j]
        dtype = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(views[a['bufferView']], dtype, offset=a.get('byteOffset', 0),
                             count=a['count']*(3 if a['type'] == 'VEC3' else 1))

    for mesh in doc['meshes']:
        p, = mesh['primitives']
        xyz = accessor(p['attributes']['POSITION']).reshape(-1, 3)
        ids = accessor(p['indices']) if 'indices' in p else np.arange(len(xyz))
        yield {'POSITION': xyz}, ids.reshape(-1, 3)


def indexed(attrs, faces):
    # BMesh disallows repeated triangles. Retain every copy on its own UV seam.
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in attrs['POSITION']]
    for tri in faces:
        corners = [verts[j] for j in tri]
        if bm.faces.get(corners):
            corners = [bm.verts.new(v.co) for v in corners]
        bm.faces.new(corners)
    bm.normal_update()
    return bm


def groups(doc, start, stop, skip):
    seen = set()
    for node in doc['nodes']:
        group = []
        for j in node.get('children', []):
            child = doc['nodes'][j]
            i = child.get('mesh', -1)
            if start <= i < stop and i not in seen and i not in skip:
                seen.add(i)
                if child.get('name') == 'work':
                    yield [i]  # The workpiece has its own transform.
                else:
                    group.append(i)
        if group:
            yield group


def compress(doc, views, i, bm, uv, cell):
    attrs, ids = vertex_data(bm, uv if uv is not None else np.zeros((len(bm.faces), 3, 2)))
    if uv is None:
        del attrs['TEXCOORD_0'], attrs['TEXCOORD_1']
    elif cell:
        # r147 aliases the primary UVs for AO. Avoid storing the robot atlas twice.
        del attrs['TEXCOORD_1']
    p = doc['meshes'][i]['primitives'][0]
    p['indices'] = len(doc['accessors'])
    doc['accessors'].append(dict(type='SCALAR'))
    p['attributes'] = {}
    p['extensions'] = {DRACO: dict(bufferView=len(views), attributes={})}
    views.append(None)
    encode(doc, views, i, attrs, ids, bits=20, uv_bits=20)


def build(name, source, raw):
    cell = name == 'autopaste'
    doc = deepcopy(source)
    doc.update(accessors=[], images=[], textures=[], extensionsUsed=[DRACO], extensionsRequired=[DRACO])
    shapes = {n['mesh']: n['extras']['shape'] for n in source['nodes'] if 'mesh' in n} if not cell else {}
    views, meshes, skip = [], {}, set()
    allowances = [0.] * len(raw)
    for i, item in enumerate(raw):
        mat = source['materials'][source['meshes'][i]['primitives'][0]['material']]
        role = mat['name']
        bm = meshes[i] = indexed(*item) if cell else weld(*item, tolerance=.000001)
        if role in PLAIN:
            skip.add(i)
        elif not cell or i < 16:
            allowances[i] = refine(bm, name, i, role, shapes.get(i))
        bm.verts.index_update()
        bm.faces.index_update()
        if i in skip:
            compress(doc, views, i, bm, None, cell)
    sections = [('Base', 0, 16), ('Tools', 16, 28), ('AMR', 28, 88)] if cell else [(name, 0, len(raw))]
    mapped = {}
    for label, first, end in sections:
        links = list(groups(doc, first, end, skip))
        ids = [i for link in links for i in link]
        coords, labels = atlas(meshes, ids, pad=3 if first else 5, snap=True)
        for i in ids:
            compress(doc, views, i, meshes[i], coords[i], cell)
            p = doc['meshes'][i]['primitives'][0]
            m = p['material']
            if (label, m) not in mapped:
                index = m
                if m in mapped.values():
                    index = len(doc['materials'])
                    doc['materials'].append(deepcopy(source['materials'][m]))
                mapped[label, m] = index
                doc['materials'][index]['occlusionTexture'] = dict(index=len(doc['textures']), texCoord=0 if cell else 1)
            p['material'] = mapped[label, m]
        print(label, 'compressed geometry cumulative', sum(map(len, views)), flush=True)
        # The forks move vertically, so only the fixed chassis receives floor AO.
        root = doc['nodes'][doc['scenes'][0]['nodes'][0]]
        floor_ids = set() if cell else {doc['nodes'][j]['mesh'] for j in root['children'] if 'mesh' in doc['nodes'][j]}
        image = bake(meshes, coords, labels, passes(meshes, links), lambda group: 0 if floor_ids.intersection(group) else -100)
        if name == 'cart':
            image = np.maximum(image, 128)
        doc['textures'].append(dict(source=len(doc['images'])))
        doc['images'].append(dict(name=label+' AO', mimeType='image/png', bufferView=len(views)))
        views.append(png(image))
        print(label, 'AO min', image.min(), 'bytes', len(views[-1]), flush=True)
    return pack(doc, views), allowances


def round_cylinder(bm):
    # Find the axis from the two cap centres, not the wheel's orientation in the scene.
    centers = [v for v in bm.verts if len(v.link_edges) > 8]
    assert len(centers) == 2
    axis = centers[1].co-centers[0].co
    mid = (centers[0].co+centers[1].co)*.5
    radius = centers[0].link_edges[0].calc_length()
    count = len(centers[0].link_edges)
    bm.clear()
    transform = Matrix.Translation(mid) @ Vector((0, 0, 1)).rotation_difference(axis).to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=2*count, radius1=radius,
                          radius2=radius, depth=axis.length, matrix=transform)
    bm.normal_update()
    return radius*(1-cos(pi/count))  # sagitta of the original rim


def refine(bm, name, i, role, shape):
    rounding = round_cylinder(bm) if shape == 'CylinderGeometry' else 0.
    widest = 0.
    # Only dissolve proven convex, closed components. Face support planes
    # bound the solid's thickness even when it is rotated in model space.
    for part in list(components(bm)):
        if len(part) > 100:
            continue
        edges = list(dict.fromkeys(e for v in part for e in v.link_edges))
        if any(not e.is_contiguous for e in edges):
            continue
        faces = list(dict.fromkeys(f for v in part for f in v.link_faces))
        if len(part)-len(edges)+len(faces) != 2:
            continue
        xyz = np.array([v.co for v in part])
        normals = np.array([f.normal for f in faces])
        distances = xyz @ normals.T
        offsets = (np.array([f.verts[0].co for f in faces])*normals).sum(1)
        if (distances-offsets).max() > .000001:
            continue
        thickness = np.ptp(distances, axis=0).min()
        tower = name == 'forklift' and shape == 'ExtrudeGeometry' and thickness > .03
        limit = .004
        if tower:
            limit = .0135 if .1 < thickness < .2 else .015
        elif name == 'autopaste':
            limit = min(limit, thickness*.085, .0018 if len(part) > 40 else .0035)
        elif shape == 'CylinderGeometry':
            limit = .0025 if role == 'steel' else .003
        elif thickness < .045:
            limit = .002 if thickness < .035 else .003
        width = min(limit, thickness*.249)
        if width < .0015:
            continue
        # Keep the curved sides of the extrusions and roll only their rims.
        bmesh.ops.dissolve_limit(bm, angle_limit=radians(.1), verts=part, edges=edges)
        bm.normal_update()
        sharp = [e for e in edges if e.is_valid and e.is_manifold and e.calc_face_angle() > radians(40)]
        if sharp:
            profile = .5 if thickness > .1 else .82
            bmesh.ops.bevel(bm, geom=sharp, offset=width, segments=3 if tower else 2,
                            clamp_overlap=True, affect='EDGES', profile=profile)
            widest = max(widest, width)
            print('bevel', i, role, round(width*1000, 3))
    triangulate(bm, rebuild=True)
    bm.normal_update()
    return 1000*(widest+rounding)


def passes(meshes, links):
    for link in links:
        # Only c12 is double-sided in the cell and is excluded entirely.
        faces = {i: meshes[i].faces for i in link}
        yield faces, faces.copy()


def bounds(doc, items, j):
    def collect(k, parent):
        node = doc['nodes'][k]
        x, y, z, w = node.get('rotation', (0, 0, 0, 1))
        transform = parent @ Matrix.LocRotScale(Vector(node.get('translation', (0, 0, 0))),
                                                Quaternion((w, x, y, z)), Vector(node.get('scale', (1, 1, 1))))
        if 'mesh' in node:
            a, faces = items[node['mesh']]
            mat = np.asarray(transform)
            yield a['POSITION'][np.unique(faces)] @ mat[:3, :3].T+mat[:3, 3], len(faces)
        for child in node.get('children', []):
            yield from collect(child, transform)

    arrays, counts = zip(*collect(j, Matrix.Identity(4)))
    points = np.vstack(arrays)
    return np.array([points.min(0), points.max(0)]), sum(counts)


def check_uv(uv):
    assert uv.min() >= 0 and uv.max() <= 1
    assert (abs(np.linalg.det(uv[:, 1:]-uv[:, :1])) > 1e-12).all()
    # Include triangles crossing a strip boundary in both strips.
    lo, hi = uv[:, :, 1].min(1), uv[:, :, 1].max(1)
    for k in range(32):
        strip = uv[(lo < (k+1)/32) & (hi > k/32)]
        assert not len(overlaps(strip)[0]), k


def fixed_distance(old, new):
    # Match oriented triangles, including multiplicity, across Draco reordering.
    # Barycentric interpolation bounds the pointwise error in both directions
    # by the largest corner displacement, even on very thin triangles where
    # single-precision nearest-surface queries lose accuracy.
    from mathutils.kdtree import KDTree
    xyz = np.unique(new[0]['POSITION'], axis=0)
    tree = KDTree(len(xyz))
    for j, point in enumerate(xyz):
        tree.insert(point, j)
    tree.balance()

    def triangles(item):
        matches = [tree.find(p) for p in item[0]['POSITION']]
        ids = np.array([j for _, j, _ in matches])[item[1]]
        return sorted(min((a, b, c), (b, c, a), (c, a, b)) for a, b, c in ids), max(d for _, _, d in matches)

    original, error = triangles(old)
    result, _ = triangles(new)
    assert original == result
    return error*1000


def verify(name, source, raw, data, allowances):
    doc, views = read(data)
    assert source['nodes'] == doc['nodes'] and source['scenes'] == doc['scenes']
    cell = name == 'autopaste'
    print(name, 'identical nodes', len(doc['nodes']), 'bytes', len(data), flush=True)
    assert not cell or len(doc['nodes']) == 572
    decoded = [decode(doc, views, i) for i in range(len(raw))]
    for j, n in enumerate(doc['nodes']):
        key = n.get('name', '')
        if not (key == name or key.startswith('P_') or key == 'forks'):
            continue
        old, count = bounds(source, raw, j)
        new, total = bounds(doc, decoded, j)
        delta = abs(new-old).max()*1000
        print('bounds', key, round(delta, 5), 'mm tris', total, flush=True)
        limit = 25000 if key.startswith('P_cell_base') else count
        if not cell:
            limit = 15000 if name == 'forklift' else 8000
        assert delta <= 2 and total <= limit
    rng = np.random.default_rng(147)
    charts = [[] for _ in doc['images']]
    for i, (attrs, faces) in enumerate(decoded):
        old = source['meshes'][i]['primitives'][0]
        new = doc['meshes'][i]['primitives'][0]
        mat = doc['materials'][new['material']].copy()
        ao = mat.pop('occlusionTexture', None)
        assert mat == source['materials'][old['material']]
        assert (ao is None) == (mat['name'] in PLAIN)
        assert np.allclose(np.linalg.norm(attrs['NORMAL'], axis=1), 1, atol=.001)
        if ao:
            if not cell:
                assert np.array_equal(attrs['TEXCOORD_0'], attrs['TEXCOORD_1'])
            charts[ao['index']].append(attrs['TEXCOORD_0'][faces].astype(float))
        a, area, pa = sample_surface(raw[i], rng)
        b, result, pb = sample_surface(decoded[i], rng)
        change = abs(result/area-1)*100
        fixed = allowances[i] == 0
        if fixed:
            forward = back = fixed_distance(raw[i], decoded[i])
        else:
            forward, back = max_distance(pa, b), max_distance(pb, a)
        box = max(abs(fn(pa, axis=0)-fn(pb, axis=0)).max() for fn in (np.min, np.max))*1000
        print('surface', i, mat['name'], 'area%', round(change, 5), 'mm', round(forward, 6),
              round(back, 6), 'box', round(box, 5), flush=True)
        limit = .1 if fixed else min(8., allowances[i]+.01)
        assert change <= 2 and box <= 2 and max(forward, back) <= limit, i
        if fixed:
            assert len(faces) == len(raw[i][1])
    assert len(charts) == (3 if cell else 1)
    for img, tris in zip(doc['images'], charts):
        check_uv(np.vstack(tris))
        pixels = png_pixels(views[img['bufferView']])
        print(img['name'], 'UV overlaps 0, min', pixels.min(), 'max', pixels.max(), flush=True)
        assert (128 if name == 'cart' else 90) <= pixels.min() < pixels.max() == 255
    assert len(data) <= LIMITS[name]


def main():
    src, dst, *names = sys.argv[sys.argv.index('--')+1:]
    for name in names or LIMITS:
        assert name in LIMITS
        path = (PLANT if name == 'autopaste' else Path(src))/(name+'.glb')
        doc, views = read(path.read_bytes())
        raw = list(unpack(doc, views))
        data, allowances = build(name, doc, raw)
        verify(name, doc, raw, data, allowances)
        target = Path(dst)/(name+'-monitor.glb')
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        print('PASS', target, flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)

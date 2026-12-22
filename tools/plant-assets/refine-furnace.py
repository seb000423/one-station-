"""Run in Blender 4.5 background mode with -- source.glb output.glb."""
import os
from pathlib import Path
import sys
import traceback
from copy import deepcopy
from math import radians

import bmesh
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from refine_common import (DRACO, SIZE, atlas, bake, components, decode, encode, height,
                           max_distance, overlaps, pack, part_faces, png, png_pixels, read, sample_surface,
                           surface, triangulate, vertex_data, weld)

DOOR = (8, 11)
BUTTON = 15
SIDE = range(7)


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
    triangulate(bm)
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


def build(source, buffers, meshes):
    doc, views = deepcopy(source), buffers.copy()
    mapped = {}
    body = [i for i in range(7, BUTTON) if i not in DOOR]
    for name, groups, floor in [('Furnace', [body, DOOR], 0), ('Side', [[0, 1, 2, 3, 4, 5], [6]], -.018981)]:
        ids = [i for group in groups for i in group]
        split = [(i, f.index) for i in ids for f in meshes[i].faces
                 if (i == 8 and f.calc_area() < .01) or (i == 11 and f.calc_area() < .00001)]
        coords, labels = atlas(meshes, ids, split)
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
        image = bake(meshes, coords, labels, visibility_passes(meshes, groups), floor)
        doc['textures'].append(dict(sampler=0, source=len(doc['images'])))
        doc['images'].append(dict(name=name+' AO', mimeType='image/png', bufferView=len(views)))
        views.append(png(image))
        print(name, 'PNG bytes', len(views[-1]), flush=True)
    return pack(doc, views)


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
        pixels = png_pixels(blob)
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

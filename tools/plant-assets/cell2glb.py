#!/usr/bin/env python3
"""The paste cell exported from the robot simulator (a "web twin" folder) -> one plant station:
assets/models/plant/autopaste.glb and js/plant-data-autopaste.js, in the same form as the converted FBX stations
(node P_... = one object, set on its own bottom centre; a robot carries a J1...J6 node chain).

    python3 tools/plant-assets/cell2glb.py <web_twin dir>

The folder holds cell.glb (the still cell: bench, glass enclosure, jigs, racks; Y up), autopaste_cell.urdf + meshes/ (the
two arms, Z up), part.glb (the work), amr/amr.urdf + amr/meshes/ (the two-arm AMR), cell_layout.json (where things stand)
and cycle_12axis_100Hz.csv (one cycle of joint angles). The cell is set out several times (GRID_XY) inside one station.

Plain GLB (no Draco), numpy only. Every J node carries extras.axis (the joint axis in its parent frame): a cobot's wrist
axes cannot be told from the node positions alone (js/one-library.js rigOf reads it). The cycle goes into the data file as
`tracks` (deg from the first row, 10 Hz); a robot part with params.track plays it instead of the stock swing.
"""
import json, os, re, struct, sys
import xml.etree.ElementTree as ET
import numpy as np

SRC = sys.argv[1]
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
ID = 'autopaste'
LAY = json.load(open(os.path.join(SRC, 'cell_layout.json'), encoding='utf-8'))
# four cells in two rows of two (user 2026-12-20): columns 5 m apart, rows 3.6 m apart; every cell faces the same way (its AMR side toward +Y)
GRID_XY = [(x, y) for y in (-1.9, 1.7) for x in (-2.5, 2.5)]
SIZE = [10000, 6600]           # the station's footprint (ports at its X ends)
GRID = dict(part=0.004, amr=0.006)  # heavy CAD meshes are thinned: vertices in one grid cell (m) become one


# ---------- small maths ----------
def rpy(r, p, y):
    cr, sr, cp, sp, cy, sy = np.cos(r), np.sin(r), np.cos(p), np.sin(p), np.cos(y), np.sin(y)
    return np.array([[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr], [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr], [-sp, cp * sr, cp * cr]])

def axang(a, rad):
    a = np.asarray(a, float); a = a / np.linalg.norm(a); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(rad) * K + (1 - np.cos(rad)) * K @ K

def T(R=np.eye(3), t=(0, 0, 0)):
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = t; return M

def quat(R):  # x, y, z, w
    t = np.trace(R)
    if t > 0: s = np.sqrt(t + 1) * 2; q = [(R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, s / 4]
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]: s = np.sqrt(1 + R[0, 0] - R[1, 1] - R[2, 2]) * 2; q = [s / 4, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s, (R[2, 1] - R[1, 2]) / s]
    elif R[1, 1] > R[2, 2]: s = np.sqrt(1 + R[1, 1] - R[0, 0] - R[2, 2]) * 2; q = [(R[0, 1] + R[1, 0]) / s, s / 4, (R[1, 2] + R[2, 1]) / s, (R[0, 2] - R[2, 0]) / s]
    else: s = np.sqrt(1 + R[2, 2] - R[0, 0] - R[1, 1]) * 2; q = [(R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, s / 4, (R[1, 0] - R[0, 1]) / s]
    return [round(float(v), 7) for v in q]

def qmat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])

fl = lambda s, d=(0, 0, 0): [float(v) for v in s.split()] if s else list(d)
apply = lambda M, tris: tris @ M[:3, :3].T + M[:3, 3]
YUP2ZUP = T(np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]))  # (x, y, z) Y up -> (x, -z, y) Z up


# ---------- reading meshes ----------
def stl(path):
    b = open(path, 'rb').read(); n = int(np.frombuffer(b[80:84], '<u4')[0])
    if 84 + 50 * n != len(b): raise SystemExit('not a binary STL: ' + path)
    return np.frombuffer(b, dtype=np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), count=n, offset=84)['v'].astype(np.float64)

def glb(path):
    """a plain GLB -> [(triangles (n, 3, 3) in the file's own frame, rgba)], one entry per colour"""
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bin_ = b[20 + n + 8:]
    if 'KHR_draco_mesh_compression' in j.get('extensionsUsed', []): raise SystemExit('Draco GLB is not read: ' + path)
    CT = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}; NC = {'SCALAR': 1, 'VEC3': 3}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; dt = np.dtype(CT[a['componentType']]); k = NC[a['type']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride') or dt.itemsize * k
        raw = np.frombuffer(bin_, dtype=np.uint8, count=st * (a['count'] - 1) + dt.itemsize * k, offset=off)
        return np.lib.stride_tricks.as_strided(raw, shape=(a['count'], dt.itemsize * k), strides=(st, 1)).copy().view(dt).reshape(a['count'], k)
    out = {}
    def walk(i, M):
        nd = j['nodes'][i]
        if 'matrix' in nd: L = np.array(nd['matrix'], float).reshape(4, 4).T
        else: L = T(qmat(nd.get('rotation', [0, 0, 0, 1])) * np.array(nd.get('scale', [1, 1, 1])), nd.get('translation', [0, 0, 0]))
        M = M @ L
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']:
                if p.get('mode', 4) != 4: continue
                v = acc(p['attributes']['POSITION']).astype(np.float64); idx = acc(p['indices']).ravel() if 'indices' in p else np.arange(len(v))
                m = j['materials'][p['material']] if 'material' in p else {}; c = m.get('pbrMetallicRoughness', {}).get('baseColorFactor', [0.8, 0.8, 0.82, 1])
                out.setdefault(tuple(round(float(x), 3) for x in c), []).append(apply(M, v[idx].reshape(-1, 3, 3)))
        for c in nd.get('children', []): walk(c, M)
    for r in j['scenes'][j.get('scene', 0)]['nodes']: walk(r, np.eye(4))
    return [(np.concatenate(t), list(c)) for c, t in out.items()]

def weld(tris, grid=None):
    """triangles (n, 3, 3) -> vertices, indices. grid (m): vertices in one grid cell become one (a coarse copy of a heavy CAD mesh)."""
    v = tris.reshape(-1, 3); key = np.round(v / (grid or 1e-6)).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
    idx = inv.reshape(-1, 3); ok = (idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])
    if grid:  # the cell's vertex = the mean of what fell into it
        vs = np.zeros((len(first), 3)); np.add.at(vs, inv, v); vs /= np.bincount(inv, minlength=len(first))[:, None]
    else: vs = v[first]
    idx = idx[ok]; used = np.unique(idx); remap = np.full(len(vs), -1); remap[used] = np.arange(len(used))
    return vs[used], remap[idx]


class Glb:
    def __init__(self): self.bin = bytearray(); self.views = []; self.acc = []; self.meshes = []; self.mats = []; self.nodes = []; self.matkey = {}; self.meshkey = {}; self.tris = 0
    def _view(self, data, target):
        while len(self.bin) % 4: self.bin.append(0)
        self.views.append({'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data), 'target': target}); self.bin += data; return len(self.views) - 1
    def material(self, rgba):
        key = tuple(round(float(c), 3) for c in rgba)
        if key not in self.matkey:
            m = {'name': 'c%d' % len(self.mats), 'pbrMetallicRoughness': {'baseColorFactor': list(key), 'metallicFactor': 0.45, 'roughnessFactor': 0.4}}
            if key[3] < 0.99: m['alphaMode'] = 'BLEND'; m['doubleSided'] = True
            self.matkey[key] = len(self.mats); self.mats.append(m)
        return self.matkey[key]
    def mesh(self, key, tris, rgba, grid=None):
        """one primitive, positions only (three.js shades a mesh without normals flat, the CAD look); the same key = the same mesh"""
        if key in self.meshkey: return self.meshkey[key]
        v, idx = weld(tris, grid); v = v.astype('<f4'); it = '<u2' if len(v) < 65535 else '<u4'; self.tris += len(idx)
        pv = self._view(v.tobytes(), 34962); iv = self._view(idx.astype(it).tobytes(), 34963)
        self.acc.append({'bufferView': pv, 'componentType': 5126, 'count': len(v), 'type': 'VEC3', 'min': v.min(0).tolist(), 'max': v.max(0).tolist()})
        self.acc.append({'bufferView': iv, 'componentType': 5123 if it == '<u2' else 5125, 'count': int(idx.size), 'type': 'SCALAR'})
        self.meshes.append({'primitives': [{'attributes': {'POSITION': len(self.acc) - 2}, 'indices': len(self.acc) - 1, 'material': self.material(rgba)}]})
        self.meshkey[key] = len(self.meshes) - 1; return self.meshkey[key]
    def node(self, name, parent=None, t=None, q=None, mesh=None, extras=None):
        n = {'name': name}
        if t is not None: n['translation'] = [round(float(x), 6) for x in t]
        if q is not None: n['rotation'] = q
        if mesh is not None: n['mesh'] = mesh
        if extras: n['extras'] = extras
        self.nodes.append(n); i = len(self.nodes) - 1
        if parent is not None: self.nodes[parent].setdefault('children', []).append(i)
        return i
    def write(self, path, roots):
        j = {'asset': {'version': '2.0', 'generator': 'one-station cell2glb'}, 'scene': 0, 'scenes': [{'name': ID, 'nodes': roots}], 'nodes': self.nodes, 'meshes': self.meshes,
             'materials': self.mats, 'accessors': self.acc, 'bufferViews': self.views, 'buffers': [{'byteLength': len(self.bin)}]}
        js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); bn = bytes(self.bin) + b'\0' * (-len(self.bin) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bn))); f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js); f.write(struct.pack('<II', len(bn), 0x004E4942)); f.write(bn)


G = Glb()
ZUP = [-0.7071068, 0, 0, 0.7071068]  # Z-up content under a Y-up node


class Urdf:
    """links with their visuals (triangles per colour, in the link frame) and the joint tree"""
    def __init__(self, path, grid=None):
        r = ET.parse(path).getroot(); d = os.path.dirname(path); self.vis = {}; self.kids = {}; self.tag = os.path.basename(path)
        for l in r.findall('link'):
            out = []
            for v in l.findall('visual'):
                g = v.find('geometry')[0]; o = v.find('origin'); M = T(rpy(*fl(o.get('rpy') if o is not None else None)), fl(o.get('xyz') if o is not None else None))
                if g.tag != 'mesh': continue
                f = os.path.join(d, g.get('filename')); sc = np.array(fl(g.get('scale'), (1, 1, 1)))
                c = v.find('material/color'); rgba = fl(c.get('rgba')) if c is not None else [0.86, 0.87, 0.89, 1]
                # the arm links come both as .glb and .STL: the STL is read (one colour a link)
                alt = f[:-4] + '.STL'
                groups = [(stl(alt if os.path.exists(alt) else f), rgba)] if f.lower().endswith('.stl') or os.path.exists(alt) else glb(f)
                for k, (tris, col) in enumerate(groups): out.append(dict(key=(os.path.relpath(f, SRC), k), tris=apply(M, tris * sc), rgba=col, grid=grid))
            self.vis[l.get('name')] = out
        for j in r.findall('joint'):
            o = j.find('origin'); a = j.find('axis')
            self.kids.setdefault(j.find('parent').get('link'), []).append(dict(name=j.get('name'), type=j.get('type'), child=j.find('child').get('link'),
                R=rpy(*fl(o.get('rpy') if o is not None else None)), t=fl(o.get('xyz') if o is not None else None), axis=fl(a.get('xyz'), (0, 0, 1)) if a is not None else [0, 0, 1]))

    def build(self, root, parent, q={}, rig=None, extra=None):
        """nodes for link `root` and what hangs on it, under `parent` (a Z-up frame at that link). q: joint name -> value (rad, m).
        rig: a regex whose group 1 is the axis number — those joints become J<n> nodes. Returns the triangles in the root frame."""
        world = []
        def link(name, node, M):
            for k, v in enumerate(self.vis.get(name, [])):
                G.node(f'{name}_{k}', node, mesh=G.mesh(v['key'], v['tris'], v['rgba'], v['grid'])); world.append(apply(M, v['tris']))
            if extra and name == extra['link']: extra['add'](node, M, world)
            for j in self.kids.get(name, []):
                val = q.get(j['name'], 0.0); m = re.search(rig, j['name']) if rig else None
                if j['type'] == 'revolute': R = j['R'] @ axang(j['axis'], val); t = j['t']
                elif j['type'] == 'prismatic': R = j['R']; t = np.array(j['t']) + j['R'] @ np.array(j['axis']) * val
                else: R = j['R']; t = j['t']
                ex = {'axis': [round(float(x), 6) for x in j['R'] @ np.array(j['axis'])]} if m else None
                link(j['child'], G.node(f'J{m.group(1)}' if m else j['child'], node, t=t, q=quat(R), extras=ex), M @ T(R, t))
        link(root, parent, np.eye(4)); return np.concatenate(world)


def part(name, tris_world, build):
    """one station object: node `name` on its bottom centre. tris_world: its triangles in the cell frame (m, Z up);
    build(node): adds the content, given in the cell frame. Returns (root, size mm, bottom centre mm in the cell frame)."""
    p = tris_world.reshape(-1, 3); lo, hi = p.min(0), p.max(0); c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]
    root = G.node(name); z = G.node(name + '_zup', root, q=ZUP); build(G.node(name + '_body', z, t=[-c[0], -c[1], -c[2]]))
    return root, [int(round(v * 1000)) for v in (hi - lo)], [v * 1000 for v in c]


# ---------- the sources ----------
# the cell stands on the factory's own floor: the exported floor slab and the lines painted on it are left out (everything below 6 mm)
CELL = [(t[t[:, :, 2].max(1) > 0.006], c) for t, c in ((apply(YUP2ZUP, t), c) for t, c in glb(os.path.join(SRC, 'cell.glb')))]
CELL = [(t, c) for t, c in CELL if len(t)]
ARMS = Urdf(os.path.join(SRC, 'autopaste_cell.urdf'))
AMR = Urdf(os.path.join(SRC, LAY['amr']['file']), GRID['amr'])
WORK = np.concatenate([t for t, _ in glb(os.path.join(SRC, 'part.glb'))]); _v, _i = weld(WORK, GRID['part']); WORK = _v[_i]
# one cycle of joint angles: rad at 100 Hz -> deg from the first row (the pose the arms are built in) at 10 Hz
csv = np.genfromtxt(os.path.join(SRC, 'cycle_12axis_100Hz.csv'), delimiter=',', names=True)
HOME = {f'{a}_j{k}': float(csv[f'{a}_j{k}_rad'][0]) for a in ('hold', 'disp') for k in range(1, 7)}
STEP = 10; DUR = float(csv['t_s'][-1])
tracks = {a: np.round(np.degrees(np.stack([csv[f'{a}_j{k}_rad'][::STEP] - csv[f'{a}_j{k}_rad'][0] for k in range(1, 7)], 1)), 1).tolist() for a in ('hold', 'disp')}
PART_IN_FLANGE = np.array(LAY['part_in_hold_flange'])
MOUNT = {j['child']: T(j['R'], j['t']) for j in ARMS.kids['world']}  # hold_base_link / disp_base_link in the cell frame

roots, parts = [], []
for c, (ox, oy) in enumerate(GRID_XY):  # the cell's origin (the middle of the bench) in the station frame
    sfx = '' if c == 0 else f'_{c + 1}'; phase = round(c / len(GRID_XY), 3)  # the cells do not move in step: each starts its cycle a quarter later
    def put(node, label, kind, tw, build, extra=None):
        root, size, bc = part(node + sfx, tw, build); roots.append(root)
        parts.append([node + sfx, label, kind, size, [int(round(bc[0] + ox * 1000)), int(round(bc[1] + oy * 1000)), int(round(bc[2]))]] + ([ID, extra] if extra else []))
    put('P_cell_base', '셀 베이스', 'static', np.concatenate([t for t, _ in CELL]), lambda b: [G.node(f'cell_{i}', b, mesh=G.mesh(('cell', i), t, col)) for i, (t, col) in enumerate(CELL)])
    for arm, label in (('hold', '로봇 (파지)'), ('disp', '로봇 (도포)')):
        B = MOUNT[f'{arm}_base_link']; hold = None
        if arm == 'hold':  # the work rides in the gripper (the cycle does not say when it is on a jig)
            def add(node, M, world):
                G.node('work', node, t=PART_IN_FLANGE[:3, 3], q=quat(PART_IN_FLANGE[:3, :3]), mesh=G.mesh('work', WORK, [0.72, 0.73, 0.75, 1])); world.append(apply(M @ PART_IN_FLANGE, WORK))
            hold = dict(link='hold_flange', add=add)
        mk = lambda p, arm=arm, hold=hold: ARMS.build(f'{arm}_base_link', p, HOME, rf'^{arm}_j(\d)$', hold)
        n0 = len(G.nodes); tw = apply(B, mk(G.node('tmp'))); del G.nodes[n0:]  # a dry run for the bounding box
        put(f'P_robot_{arm}', label, 'robot', tw, lambda b, B=B, mk=mk: mk(G.node('base', b, t=B[:3, 3], q=quat(B[:3, :3]))), {'track': arm, 'cycle': round(DUR, 1), **({'phase': phase} if phase else {})})
    # the two-arm AMR, standing docked in front of the jigs with its arms down (as in the CAD)
    A = T(axang([0, 0, 1], np.radians(LAY['amr']['yaw_deg'])), LAY['amr']['pos_world_zup']); mk = lambda p: AMR.build('base_link', p, LAY['amr']['cad_pose_rad'])
    n0 = len(G.nodes); tw = apply(A, mk(G.node('tmp'))); del G.nodes[n0:]
    put('P_amr', '양팔 AMR', 'static', tw, lambda b: mk(G.node('base', b, t=A[:3, 3], q=quat(A[:3, :3]))))

H = max(p[3][2] + p[4][2] for p in parts)
G.write(os.path.join(ROOT, 'assets', 'models', 'plant', ID + '.glb'), roots)
data = {'size': [SIZE[0], SIZE[1], int(H)], 'parts': parts, 'tracks': tracks}
row = lambda a: json.dumps(a, ensure_ascii=False, separators=(',', ':'))
open(os.path.join(ROOT, 'js', f'plant-data-{ID}.js'), 'w', encoding='utf-8').write(
    '// 자동 페이스트 도포 셀 (tools/plant-assets/cell2glb.py): its size [X, Y, Z] mm, its parts\n'
    '// [GLB node, label, kind, size [X, Y, Z] mm, bottom-centre position [X, Y, Z] mm in the station frame, src, params] and\n'
    f'// tracks: one cycle ({DUR:.0f} s) of the two arms, J1..J6 in deg from their built pose, 10 rows a second. Generated, do not edit by hand.\n'
    f'window.ONE_PLANT_DATA.{ID} = {{"size":{row(data["size"])},"parts":[\n' + ',\n'.join(row(p) for p in parts) + '],\n"tracks":{\n'
    + ',\n'.join(f'"{k}":{row(v)}' for k, v in tracks.items()) + '}};\n')
print(ID, 'size', data['size'], 'parts', len(parts), 'tris', G.tris, 'glb', os.path.getsize(os.path.join(ROOT, 'assets', 'models', 'plant', ID + '.glb')) // 1024, 'KB', 'cycle', DUR, 's', len(tracks['hold']), 'rows')
for p in parts[:4]: print(' ', p[:5])

"""Rebuild C02 architecture from saved VR/photo proportions, not a VR mesh extraction.
Run via tools/blender/build-c02.ps1
Logical coordinates: X right, Y up, Z facade/front. Blender: (X, -Z, Y).
All dimensions without survey evidence remain estimates; see emitted manifest.
"""
import bpy
import bmesh
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILDING = next(b for b in json.loads((ROOT / '_ref/buildings-v2.json').read_text(encoding='utf-8'))['buildings'] if b['id'] == 'C02')
ASSETS = ROOT / 'src/assets/models'
SOURCE = ROOT / 'models/blender'
for folder in (ASSETS, SOURCE):
    folder.mkdir(parents=True, exist_ok=True)


def footprint_fit(building):
    polygon = building['polygon']
    best, cos, sin, angle = 0, 1, 0, 0
    for i, (x, z) in enumerate(polygon):
        nx, nz = polygon[(i + 1) % len(polygon)]
        dx, dz = nx - x, nz - z
        length2 = dx * dx + dz * dz
        if length2 > best:
            best = length2
            cos, sin = dx / math.sqrt(length2), -dz / math.sqrt(length2)
            angle = math.atan2(-dz, dx)
    us, vs = [], []
    for x, z in polygon:
        dx, dz = x - building['x'], z - building['z']
        us.append(dx * cos - dz * sin)
        vs.append(dx * sin + dz * cos)
    cu, cv = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2
    return dict(width=max(vs) - min(vs), depth=max(us) - min(us), angle=angle,
                x=building['x'] + cu * cos + cv * sin,
                z=building['z'] - cu * sin + cv * cos)


FIT = footprint_fit(BUILDING)
W, D = FIT['width'], FIT['depth']
P, PH, OH = 0.5, 19.0, 12.0
RECESS_DEPTH = 8.2
OW = W * 0.60
OW_BOTTOM = OW * 0.90
INNER_W, INNER_H, JAMB = OW * 0.62, 10.3, 0.85
INNER_BOTTOM = INNER_W * 0.94
INNER_DEPTH = 3.8
FRONT = D / 2
PC = 0.0
REAR = FRONT - RECESS_DEPTH

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for material in list(bpy.data.materials):
    bpy.data.materials.remove(material)
bpy.context.scene.unit_settings.system = 'METRIC'
bpy.context.scene.unit_settings.scale_length = 1.0
bpy.context.preferences.filepaths.save_version = 0


def srgb(channel):
    return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4


def material(name, color, roughness=0.9, metalness=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    rgb = tuple(srgb(v / 255) for v in color)
    mat.diffuse_color = (*rgb, 1)
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metalness
    return mat


WALL = material('terracotta-cladding', (183, 76, 56), .58, .12)
REVEAL = material('porcelain-portal', (253, 248, 234))
TRIM = material('brushed-mullion', (101, 111, 118), .4, .45)
JOINT = material('oxide-shadow-gap', (117, 46, 33), .78)
DARK = material('blue-smoke-glass', (40, 68, 80), .19, .38)
ROOF = material('gray-roof', (169, 173, 173), .95)
BASE = material('gray-plinth', (184, 183, 178), .95)


def logical(point):
    x, y, z = point
    return (x, -z, y)


def solid(name, vertices, faces, mat, bevel=0):
    mesh = bpy.data.meshes.new(name + '-mesh')
    mesh.from_pydata([logical(p) for p in vertices], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj['buildingId'] = 'C02'
    if bevel:
        modifier = obj.modifiers.new('small-edge-chamfer', 'BEVEL')
        modifier.width = bevel
        modifier.segments = 1
        modifier.affect = 'EDGES'
    return obj


def box(name, w, h, d, mat, x, y, z, bevel=0):
    vertices = [(x + a * w / 2, y + b * h / 2, z + c * d / 2)
                for a, b, c in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),
                                (-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
    return solid(name, vertices, [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)], mat, bevel)


def profile(name, points, depth, mat, z, base=P, bevel=0):
    n = len(points)
    vertices = [(x, base + y, z + dz) for dz in [0, depth] for x, y in points]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces.extend((i, (i+1) % n, (i+1) % n + n, i+n) for i in range(n))
    return solid(name, vertices, faces, mat, bevel)


# Three supplied photographs show one continuous block with a deep centered entrance recess.
box('C02-main-plinth', W+0.8, P, D+0.8, BASE, 0, P/2, 0, .025)

# The recessed entrance tapers inward toward the ground, as in the front photographs.
box('C02-main-rear-volume', W, PH, D-RECESS_DEPTH, WALL, 0, P+PH/2, -RECESS_DEPTH/2)
profile('C02-front-left-pier',
        [(-W/2, 0), (-OW_BOTTOM/2, 0), (-OW/2, OH), (-W/2, OH)],
        RECESS_DEPTH, WALL, FRONT-RECESS_DEPTH)
profile('C02-front-right-pier',
        [(OW_BOTTOM/2, 0), (W/2, 0), (W/2, OH), (OW/2, OH)],
        RECESS_DEPTH, WALL, FRONT-RECESS_DEPTH)
head_h = PH-OH
box('C02-front-head-beam', W, head_h, RECESS_DEPTH, WALL,
    0, P+OH+head_h/2, FRONT-RECESS_DEPTH/2)

# The inset reveal bands follow the same raked opening edges through the full recess.
profile('C02-recess-left-return',
        [(-OW_BOTTOM/2-.28, 0), (-OW_BOTTOM/2, 0), (-OW/2, OH), (-OW/2-.28, OH)],
        RECESS_DEPTH, WALL, FRONT-RECESS_DEPTH)
profile('C02-recess-right-return',
        [(OW_BOTTOM/2, 0), (OW_BOTTOM/2+.28, 0), (OW/2+.28, OH), (OW/2, OH)],
        RECESS_DEPTH, WALL, FRONT-RECESS_DEPTH)
box('C02-recess-soffit', OW, .24, RECESS_DEPTH, WALL,
    0, P+OH-.12, FRONT-RECESS_DEPTH/2)
# Shadow joints of the red panels visible in the front photo. Pitch is estimated.
for i in range(1, 26):
    y = PH*i/26
    if y >= OH:
        box(f'C02-panel-seam-{i}', W, .028, .018, JOINT, 0, P+y, FRONT+.005)
    else:
        gap = OW_BOTTOM + (OW-OW_BOTTOM)*y/OH
        for sign in (-1, 1):
            box(f'C02-panel-seam-{i}-{sign}', (W-gap)/2, .028, .018, JOINT,
                sign*(gap+W)/4, P+y, FRONT+.005)
for i in range(1, 11):
    x = W*(i/11-.5)
    bot = 0 if abs(x) >= OW/2 else OH
    box(f'C02-vertical-joint-{i}', .019, PH-bot, .018, JOINT, x, P+(PH+bot)/2, FRONT+.005)
CURTAIN_H = OH-.28
CURTAIN_Z = REAR+.20
box('C02-recess-curtain-wall', OW-.45, CURTAIN_H, .14, DARK,
    0, P+CURTAIN_H/2, CURTAIN_Z)
for i in range(1, 9):
    x = -(OW-.45)/2 + (OW-.45)*i/9
    box(f'C02-curtain-mullion-v-{i}', .075, CURTAIN_H, .18, TRIM,
        x, P+CURTAIN_H/2, CURTAIN_Z+.015)
for i, y in enumerate([3.1, 6.0, 8.9], start=1):
    box(f'C02-curtain-mullion-h-{i}', OW-.45, .075, .18, TRIM,
        0, P+y, CURTAIN_Z+.015)

# The smaller white portal stands inside the outer recess; the doors sit in the glass wall.
PORTAL_Z = FRONT-3.5
profile('C02-inner-left-jamb',
        [(-INNER_BOTTOM/2, 0), (-INNER_BOTTOM/2+JAMB, 0),
         (-INNER_W/2+JAMB, INNER_H), (-INNER_W/2, INNER_H)],
        INNER_DEPTH, REVEAL, PORTAL_Z)
profile('C02-inner-right-jamb',
        [(INNER_BOTTOM/2-JAMB, 0), (INNER_BOTTOM/2, 0),
         (INNER_W/2, INNER_H), (INNER_W/2-JAMB, INNER_H)],
        INNER_DEPTH, REVEAL, PORTAL_Z)
lintel_bottom_w = INNER_BOTTOM + (INNER_W-INNER_BOTTOM)*(INNER_H-JAMB)/INNER_H
profile('C02-inner-portal-lintel',
        [(-lintel_bottom_w/2, INNER_H-JAMB), (lintel_bottom_w/2, INNER_H-JAMB),
         (INNER_W/2, INNER_H), (-INNER_W/2, INNER_H)],
        INNER_DEPTH, REVEAL, PORTAL_Z)
DOOR_W, DOOR_H = 7.2, 5.2
DOOR_Z = REAR+.31
box('C02-entrance-doors', DOOR_W, DOOR_H, .14, DARK,
    0, P+DOOR_H/2, DOOR_Z)
for i in range(1, 5):
    x = -DOOR_W/2+DOOR_W*i/5
    box(f'C02-door-mullion-{i}', .08, DOOR_H, .18, TRIM,
        x, P+DOOR_H/2, DOOR_Z+.03)
box('C02-door-transom', DOOR_W, .12, .18, TRIM,
    0, P+DOOR_H-.06, DOOR_Z+.03)
box('C02-entrance-threshold', INNER_BOTTOM, .08, .6, BASE,
    0, P+.04, FRONT-.1)

# Sparse punched openings replace the former repeated full-height side glazing.
side_windows = [
    (FRONT-7.0, 15.0, .95, 1.05),
    (FRONT-13.0, 11.5, 1.05, 1.15),
    (FRONT-17.0, 16.1, .82, .92),
    (FRONT-23.5, 8.3, 1.0, 1.1),
    (FRONT-27.5, 13.2, .88, .92),
    (FRONT-32.0, 5.6, 1.1, 1.0),
    (FRONT-36.0, 14.2, .95, 1.05),
]
for i, (z, y, width, height) in enumerate(side_windows, start=1):
    box(f'C02-side-window-{i}', .10, height, width, DARK,
        W/2+.035, P+y, z)
# A low service opening is visible near the front end of the photographed side wall.
box('C02-side-service-opening', .12, 2.7, 2.2, DARK,
    W/2+.04, P+1.35, FRONT-4.0)

# One continuous roof plane and a restrained perimeter upstand keep the box silhouette.
ROOF_TOP = P+PH+.3
box('C02-main-roof-slab', W, .3, D, ROOF, 0, ROOF_TOP-.15, 0)
PARAPET_H = .7
for edge, width, depth, x, z in [
    ('front', W, .28, 0, FRONT-.14),
    ('back', W, .28, 0, -FRONT+.14),
    ('left', .28, D, -W/2+.14, 0),
    ('right', .28, D, W/2-.14, 0),
]:
    box('C02-main-parapet-'+edge, width, PARAPET_H, depth, WALL,
        x, ROOF_TOP+PARAPET_H/2, z, .012)
box('C02-roof-equipment', 3.5, .5, 2.6, ROOF,
    W*.39, ROOF_TOP+.25, -D*.18, .025)

# The roof crop shows a square diagonal lattice to the rear and a smaller
# dark panel nearer the entrance. No interior void or use is inferred.
box('C02-roof-lattice-base', 25.6, .12, 25.6, DARK, 0, ROOF_TOP+.06, -12.1)
for side in (-1,1):
    for i in range(-7,8):
        p=i*1.6
        span=(12.8-abs(p))*2*math.sqrt(2)
        cross=box(f'C02-roof-lattice-{side}-{i}', span, .17, .26, REVEAL,
                  p, ROOF_TOP+.205, -12.1+side*p)
        # Mesh vertices are already expressed in the building frame.
        from mathutils import Matrix, Vector
        pivot=Vector((p,12.1-side*p,ROOF_TOP+.205))
        turn=Matrix.Rotation(math.radians(side*45),4,'Z')
        cross.data.transform(Matrix.Translation(pivot) @ turn @ Matrix.Translation(-pivot))
box('C02-roof-panel-base', 13, .18, 12.5, BASE, 0, ROOF_TOP+.09, 13.7)
box('C02-roof-panel', 12, .15, 11.5, TRIM, 0, ROOF_TOP+.255, 13.7)
for x in (-3.6,3.6):
    for z in (24,30):
        box(f'C02-roof-vent-{x}-{z}', 1.7, .48, 1.3, DARK, x, ROOF_TOP+.24,z)

# Short centered entrance steps.
for i in range(3):
    h = P*(i+1)/3
    box('C02-entrance-step-'+str(i), INNER_W+2, h, .42, BASE,
        0, h/2, FRONT+.36+(2-i)*.42, .012)
# Lightweight native inspection views; cameras/lights are excluded from the web asset.
from mathutils import Vector
camera_data=bpy.data.cameras.new('C02-inspection-camera')
camera=bpy.data.objects.new('C02-inspection-camera',camera_data)
bpy.context.collection.objects.link(camera)
camera.location=logical((PC+28,28,FRONT+66))
target=Vector(logical((PC+7,8,FRONT-1)))
camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
camera_data.lens=40
bpy.context.scene.camera=camera
bpy.context.scene.render.engine='BLENDER_EEVEE'
bpy.context.scene.render.resolution_x=1400
bpy.context.scene.render.resolution_y=900
bpy.context.scene.render.resolution_percentage=100
bpy.context.scene.world.color=(.5,.5,.5)
light_data=bpy.data.lights.new('C02-inspection-sun','SUN')
light=bpy.data.objects.new('C02-inspection-sun',light_data)
bpy.context.collection.objects.link(light)
light.rotation_euler=(math.radians(25),math.radians(-20),math.radians(-25))
light_data.energy=3

bpy.ops.object.select_all(action='DESELECT')
for obj in bpy.context.scene.objects:
    if obj.type=='MESH': obj.select_set(True)
blend_path=SOURCE/'C02-xinnian.blend'
glb_path=ASSETS/'C02-xinnian.glb'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
bpy.ops.export_scene.gltf(filepath=str(glb_path),export_format='GLB',use_selection=True,
    export_yup=True,export_apply=True,export_extras=True,export_materials='EXPORT',
    export_cameras=False,export_lights=False)
mesh_count=sum(obj.type=='MESH' for obj in bpy.context.scene.objects)
manifest={
    'id':'C02','name':BUILDING['name'],'revision':7,'createdOn':'2026-12-18',
    'generator':'tools/blender/build-xinnian.py','blenderVersion':bpy.app.version_string,
    'coordinates':'metres; local X right / Y up / Z facade; site yaw applied by adapter',
    'fit':FIT,'footprint':BUILDING['polygon'],
    'dimensions':{'plinth':P,'bodyHeight':PH,'overallHeight':ROOF_TOP+PARAPET_H,
                  'frontOpeningWidth':OW,'frontOpeningBottomWidth':OW_BOTTOM,
                  'frontOpeningTaperRatio':OW_BOTTOM/OW,'frontOpeningHeight':OH,
                  'entryPortalWidth':INNER_W,'entryPortalBottomWidth':INNER_BOTTOM,
                  'entryPortalTaperRatio':INNER_BOTTOM/INNER_W,'entryPortalHeight':INNER_H,'entranceRecessDepth':RECESS_DEPTH,
                  'front':FRONT,'frontCenter':PC,'roofTop':ROOF_TOP},
    'references':['tools/mark/satellite.png','https://view.lanjiukj.com/#/panoview/50795?lan=0d6998',
                  '_ref/refs/shots/xinnian-vr.png','_ref/refs/shots/xinnian-real.png',
                  '_ref/refs/user-2026-12-15/c02-front-right.jpg',
                  '_ref/refs/user-2026-12-15/c02-front-center-a.jpg',
                  '_ref/refs/user-2026-12-15/c02-front-center-b.jpg'],
    'limits':['Reconstructed from saved VR and supplied real-photo views; no original VR mesh was extracted.',
              'Footprint, placement and orientation inherit the campus data; opening taper and side-window dimensions are visual estimates.',
              'The opposite facade is unverified. Roof lattice and panel locations approximate the satellite crop.',
              'Terracotta colour, reflectance and joint spacing estimated from the front photographs.'],
    'meshCount':mesh_count,'glbBytes':glb_path.stat().st_size
}
(ASSETS/'C02-xinnian.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('C02_BLENDER_BUILD '+json.dumps({'blend':str(blend_path),'glb':str(glb_path),'meshCount':mesh_count,'glbBytes':glb_path.stat().st_size},ensure_ascii=False))

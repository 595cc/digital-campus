import bpy
import math
from pathlib import Path
from mathutils import Vector

root = Path(bpy.data.filepath).resolve().parents[2]
model_root = bpy.data.objects.new('C02-local-frame', None)
model_root.empty_display_type = 'CUBE'
model_root['buildingId'] = 'C02'
model_root['metersPerUnit'] = 1.0
model_root['frontAxis'] = '+Z (Three.js local frame)'
root_collection = bpy.data.collections.new('C02 - Facade from VR and real photos')
bpy.context.scene.collection.children.link(root_collection)
model_root.users_collection[0].objects.unlink(model_root) if model_root.users_collection else None
root_collection.objects.link(model_root)

category_names = {
    'structure': '01 - Continuous main volume',
    'wing': '02 - Side facade and punched windows',
    'opening': '03 - Entrance recess and glazing',
    'roof': '04 - Roof slabs and parapets',
    'access': '05 - Plinth and access steps',
    'inspection': '90 - Blender inspection only',
}
collections = {}
for key, label in category_names.items():
    col = bpy.data.collections.new(label)
    root_collection.children.link(col)
    collections[key] = col


def category_for(name):
    n = name.lower()
    if any(v in n for v in ('roof', 'parapet')): return 'roof'
    if any(v in n for v in ('step-', 'plinth', 'threshold')): return 'access'
    if any(v in n for v in ('wing-', 'pier-', 'bay-', 'arcade-', 'side-window')): return 'wing'
    if any(v in n for v in ('door', 'window', 'inner-', 'portal-soffit')): return 'opening'
    return 'structure'

mesh_objects = [o for o in list(bpy.context.scene.objects) if o.type == 'MESH']
for obj in mesh_objects:
    for col in list(obj.users_collection): col.objects.unlink(obj)
    collections[category_for(obj.name)].objects.link(obj)
    obj.parent = model_root
    obj['role'] = category_for(obj.name)

# Keep the model centered within its inherited campus footprint.
import json
buildings = json.loads((root/'_ref/buildings-v2.json').read_text(encoding='utf-8'))['buildings']
b = next(b for b in buildings if b['id'] == 'C02')
poly=b['polygon'];best=0;co=1;si=0;angle=0
for i,(x,z) in enumerate(poly):
    nx,nz=poly[(i+1)%len(poly)];dx,dz=nx-x,nz-z;ll=dx*dx+dz*dz
    if ll>best: best=ll;co=dx/math.sqrt(ll);si=-dz/math.sqrt(ll);angle=math.atan2(-dz,dx)
us=[(x-b['x'])*co-(z-b['z'])*si for x,z in poly]
vs=[(x-b['x'])*si+(z-b['z'])*co for x,z in poly]
cu=(min(us)+max(us))/2;cv=(min(vs)+max(vs))/2
width=max(vs)-min(vs);depth=max(us)-min(us)
front=depth/2
# Organize inspection camera and lights separately from the web model.
for obj in list(bpy.context.scene.objects):
    if obj.type in {'CAMERA','LIGHT'}:
        for col in list(obj.users_collection): col.objects.unlink(obj)
        collections['inspection'].objects.link(obj)
        obj['inspectionOnly']=True
# Neutral floor exists only for the editable Blender inspection scene.
floor_mat=bpy.data.materials.new('inspection-ground-gray');floor_mat.diffuse_color=(.38,.4,.4,1)
bpy.ops.mesh.primitive_plane_add(size=max(depth+50,width+50), location=(0,0,-.06))
floor=bpy.context.object;floor.name='C02-inspection-ground';floor['inspectionOnly']=True
for col in list(floor.users_collection): col.objects.unlink(floor)
collections['inspection'].objects.link(floor);floor.data.materials.append(floor_mat)

# Source scene validation before packaging.
assert model_root['buildingId']=='C02'
assert len([o for c in root_collection.children if c.name.startswith(('01','02','03','04','05','06')) for o in c.objects if o.type=='MESH']) >= 40
assert not any(o.type=='FONT' and o.get('buildingId')=='C02' for o in bpy.context.scene.objects), 'The oversized forecourt title plaque must be removed'
for obj in mesh_objects:
    assert all(math.isfinite(v) for vert in obj.data.vertices for v in vert.co)

blend_path=root/'models/blender/C02-xinnian.blend'
bpy.context.preferences.filepaths.save_version=0
# Focus the Blender viewport on the building; keep all modeled parts editable.
for area in [a for screen in bpy.data.screens for a in screen.areas if a.type=='VIEW_3D']:
    area.spaces.active.region_3d.view_distance=115
    area.spaces.active.region_3d.view_location=(0,-front*.15,10)
bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

# Build a compact web export: one joined static mesh per used material (7 draw calls),
# while retaining the complete named component hierarchy above in the .blend.
export_col=bpy.data.collections.new('TEMP - optimized GLB export');bpy.context.scene.collection.children.link(export_col)
source=[o for o in bpy.context.scene.objects if o.type in {'MESH','FONT'} and not o.get('inspectionOnly') and o.get('buildingId')=='C02']
by_material={}
for src in source:
    if src.type=='FONT':
        obj=src.copy();obj.data=src.data.copy();export_col.objects.link(obj);obj.parent=None
        bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);bpy.context.view_layer.objects.active=obj
        bpy.ops.object.convert(target='MESH')
        obj=bpy.context.object
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        materials=[m for m in obj.data.materials if m]
        for mat in materials: by_material.setdefault(mat.name,[]).append(obj)
    else:
        assert len(src.data.materials)==1,src.name
        obj=src.copy();obj.data=src.data.copy();obj.parent=None;obj.matrix_world=src.matrix_world.copy();export_col.objects.link(obj)
        by_material.setdefault(obj.data.materials[0].name,[]).append(obj)

joined=[]
for mat_name,objects in sorted(by_material.items()):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects: obj.select_set(True)
    # Keep joining from applying one part's bevel to every other part of the same material.
    active=next((obj for obj in objects if not obj.modifiers),objects[0])
    bpy.context.view_layer.objects.active=active
    if len(objects)>1: bpy.ops.object.join()
    active.name='C02-GLB-'+mat_name
    active['buildingId']='C02'
    active['drawCallGroup']=mat_name
    joined.append(active)

bpy.ops.object.select_all(action='DESELECT')
for obj in joined: obj.select_set(True)
glb_path=root/'src/assets/models/C02-xinnian.glb'
bpy.ops.export_scene.gltf(filepath=str(glb_path),export_format='GLB',use_selection=True,
    export_yup=True,export_apply=True,export_extras=True,export_materials='EXPORT',
    export_cameras=False,export_lights=False)

# Discard temporary joined copies before rendering so they cannot z-fight with editable parts.
for obj in list(export_col.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.data.collections.remove(export_col)

# Render the authored Blender model with its separate inspection-only ground plane.
scene=bpy.context.scene
scene.render.engine='BLENDER_EEVEE'
scene.render.resolution_x=1400;scene.render.resolution_y=900;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.world.color=(.58,.58,.58)
(root/'.screenshots').mkdir(exist_ok=True)
scene.render.filepath=str(root/'.screenshots'/'blender-C02-facade.png')
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.render.render(write_still=True)

manifest_path=root/'src/assets/models/C02-xinnian.json'
manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
manifest['sourceModel']='models/blender/C02-xinnian.blend'
manifest['editableComponentCount']=len(mesh_objects)
manifest['meshCount']=len(mesh_objects)
manifest['webDrawCallMeshes']=len(joined)
manifest['materialNames']=sorted(by_material.keys())
manifest['glbBytes']=glb_path.stat().st_size
manifest['exportBytes']=glb_path.stat().st_size
manifest['officialVrApiSha256']='9191f5bdad04bd3cfe6db5b5b5054d2fa93e233647e5d411d9931e069993e4f1'
manifest['officialTourXmlSha256']='a15cd931960861a89516e26d4b800ae414389592fa4c9f21ff61e9a5aea2f34f'
manifest['panoramaSceneCount']=109
manifest['panoramaUse']='visual reference only; no panorama imagery is packed into Blender or GLB'
manifest['sourceReferencesUsed']=manifest['references']
manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('C02_PACKAGE_OK '+json.dumps({'blend':str(blend_path),'glb':str(glb_path),'render':scene.render.filepath,'editableParts':len(mesh_objects),'webDrawCalls':len(joined),'glbBytes':glb_path.stat().st_size,'collections':[c.name for c in root_collection.children]},ensure_ascii=False))



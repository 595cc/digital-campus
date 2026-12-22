import bpy
import json
import math
from pathlib import Path
root=Path(bpy.data.filepath).resolve().parents[2]
model=bpy.data.objects.get('C02-local-frame')
collection=bpy.data.collections.get('C02 - Facade from VR and real photos')
assert model is not None and model['buildingId']=='C02'
assert collection is not None and len(collection.children)==6
parts=[o for o in bpy.context.scene.objects if o.type=='MESH' and o.get('buildingId')=='C02' and not o.get('inspectionOnly')]
assert len(parts)>=40, f'Expected the simplified massing plus facade details, got {len(parts)} components'
assert all(o.parent==model for o in parts), 'A model component is outside the C02 hierarchy'
assert all(c.objects for c in list(collection.children)[:5]), 'An architectural collection is empty'
assert not any(o.type=='FONT' and o.get('buildingId')=='C02' for o in bpy.context.scene.objects), 'The large forecourt title must not return'
assert not any(o.name.startswith('C02-entrance-marker') for o in parts), 'The removed entrance stone and base must not return'
assert bpy.data.objects.get('C02-front-head-beam') is not None
assert bpy.data.objects.get('C02-recess-curtain-wall') is not None
assert bpy.data.objects.get('C02-side-service-opening') is not None
def logical_x_ranges_at_height(obj):
    ys=[v.co.z for v in obj.data.vertices]
    low,high=min(ys),max(ys)
    low_x=[v.co.x for v in obj.data.vertices if abs(v.co.z-low)<1e-5]
    high_x=[v.co.x for v in obj.data.vertices if abs(v.co.z-high)<1e-5]
    return (low,high,min(low_x),max(low_x)),(low,high,min(high_x),max(high_x))
left=bpy.data.objects['C02-front-left-pier']
right=bpy.data.objects['C02-front-right-pier']
left_low,left_high=logical_x_ranges_at_height(left)
right_low,right_high=logical_x_ranges_at_height(right)
assert left_low[3]>left_high[3]+0.5, 'Left outer entrance edge must rake toward the center at ground level'
assert right_low[2]<right_high[2]-0.5, 'Right outer entrance edge must rake toward the center at ground level'
inner_left=bpy.data.objects['C02-inner-left-jamb']
inner_right=bpy.data.objects['C02-inner-right-jamb']
inner_left_low,inner_left_high=logical_x_ranges_at_height(inner_left)
inner_right_low,inner_right_high=logical_x_ranges_at_height(inner_right)
assert inner_left_low[3]>inner_left_high[3]+0.1, 'Left white portal jamb must be slanted'
assert inner_right_low[2]<inner_right_high[2]-0.1, 'Right white portal jamb must be slanted'
assert bpy.data.objects.get('C02-wing-recessed-volume') is None
assert bpy.data.objects.get('C02-name-plinth') is None
vertex_count=0; face_count=0; lower=math.inf; upper=-math.inf
for obj in parts:
    assert len(obj.data.materials)==1 and obj.data.materials[0] is not None, obj.name
    for v in obj.data.vertices:
        p=obj.matrix_local @ v.co
        assert all(math.isfinite(c) for c in p), obj.name
        lower=min(lower,p.z);upper=max(upper,p.z)
    for poly in obj.data.polygons:
        assert poly.area>1e-10, obj.name
    vertex_count+=len(obj.data.vertices);face_count+=len(obj.data.polygons)
assert abs(lower)<1e-6, f'Model ground starts at {lower} Blender metres'
assert 20<upper<21, f'Unexpected model height {upper}'
assert not any(p.name.startswith('C02-roof-lattice-') or p.name in ('C02-roof-panel','C02-roof-panel-base') for p in parts), 'Roof lattice/panel must be removed'
roof=next(o for o in parts if o.name=='C02-main-roof-slab')
equipment=next(o for o in parts if o.name=='C02-roof-equipment')
roof_top=max((roof.matrix_local@v.co).z for v in roof.data.vertices)
equipment_bottom=min((equipment.matrix_local@v.co).z for v in equipment.data.vertices)
assert abs(roof_top-equipment_bottom)<1e-6, (roof_top,equipment_bottom)
file_images=[image for image in bpy.data.images if image.source!='VIEWER']
assert not file_images, f'External or embedded images unexpectedly present: {[image.name for image in file_images]}'
assert not any(node.type=='TEX_IMAGE' for mat in bpy.data.materials if mat.node_tree for node in mat.node_tree.nodes), 'Image texture node unexpectedly present'
glb=(root/'src/assets/models/C02-xinnian.glb').read_bytes()
assert glb[:4]==b'glTF' and int.from_bytes(glb[4:8],'little')==2
length=int.from_bytes(glb[8:12],'little');assert length==len(glb)
chunk_len=int.from_bytes(glb[12:16],'little');assert glb[16:20]==b'JSON'
doc=json.loads(glb[20:20+chunk_len].decode('utf-8').rstrip('\x00 \t\r\n'))
assert len(doc.get('meshes',[]))==7, len(doc.get('meshes',[]))
assert len(doc.get('materials',[]))==7
assert 'terracotta-cladding' in [m['name'] for m in doc['materials']], len(doc.get('materials',[]))
assert len(doc.get('textures',[]))==0 and len(doc.get('images',[]))==0
positions=[a for a in doc['accessors'] if a.get('type')=='VEC3']
mins=[min(a['min'][i] for a in positions if 'min' in a) for i in range(3)]
maxs=[max(a['max'][i] for a in positions if 'max' in a) for i in range(3)]
assert abs(mins[1])<1e-5 and 20<maxs[1]<21, (mins,maxs)
manifest=json.loads((root/'src/assets/models/C02-xinnian.json').read_text(encoding='utf-8'))
assert manifest['revision']==8 and 'entranceMarker' not in manifest and len(manifest['references'])>=6
assert manifest['dimensions']['frontOpeningWidth']>manifest['dimensions']['entryPortalWidth']
assert manifest['dimensions']['frontOpeningBottomWidth']<manifest['dimensions']['frontOpeningWidth']
assert manifest['dimensions']['entryPortalBottomWidth']<manifest['dimensions']['entryPortalWidth']
report={'ok':True,'blender':bpy.app.version_string,'collections':[c.name for c in collection.children],
        'editableMeshComponents':len(parts),'vertices':vertex_count,'faces':face_count,
        'localHeightM':[lower,upper],'roofEquipmentClearanceM':equipment_bottom-roof_top,
        'frontOpeningTaperRatio':manifest['dimensions']['frontOpeningTaperRatio'],
        'entryPortalTaperRatio':manifest['dimensions']['entryPortalTaperRatio'],
        'glbMeshes':len(doc['meshes']),'glbMaterials':len(doc['materials']),'glbBytes':len(glb),
        'glbLocalBounds':{'min':mins,'max':maxs},'panoramaTextures':len(doc.get('images',[])),
        'embeddedBlenderImages':len(file_images)}
print('C02_BLENDER_VALIDATION '+json.dumps(report,ensure_ascii=False))
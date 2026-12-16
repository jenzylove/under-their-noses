import bpy, sys, math
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
tris = 0
from mathutils import Vector
mn = Vector((1e9,)*3); mx = Vector((-1e9,)*3)
for o in objs:
    tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    for v in o.data.vertices:
        w = o.matrix_world @ v.co
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
print('MESHES', len(objs), 'TRIS', tris, 'MIN', tuple(round(x,3) for x in mn), 'MAX', tuple(round(x,3) for x in mx))
for o in objs:
    for m in o.data.materials: print('MAT', m.name)
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam); sc.camera = cam
c = (mn + mx) / 2; size = (mx - mn).length
cam.data.type = 'ORTHO'
cam.data.ortho_scale = (mx.z - mn.z)
cam.location = Vector((c.x, mn.y - 2, c.z))
cam.rotation_euler = (math.radians(90), 0, 0)
L = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); L.data.energy = 3
L.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30)); sc.collection.objects.link(L)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
sc.render.resolution_x = 600; sc.render.resolution_y = 600
sc.render.filepath = out
bpy.ops.render.render(write_still=True)

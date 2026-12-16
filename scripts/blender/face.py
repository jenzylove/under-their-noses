# Close front render of a prepared figure's head, to check the reduction
import bpy, sys, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
hv = []
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and 'head' in o.name:
        hv += [o.matrix_world @ v.co for v in o.data.vertices]
mn = Vector((min(v.x for v in hv), min(v.y for v in hv), min(v.z for v in hv)))
mx = Vector((max(v.x for v in hv), max(v.y for v in hv), max(v.z for v in hv)))
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
c = (mn + mx) / 2
cam.data.type = 'ORTHO'; cam.data.ortho_scale = (mx.z - mn.z) * 1.15
cam.location = Vector((c.x, mn.y - 2, c.z)); cam.rotation_euler = (math.radians(90), 0, 0)
L = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); L.data.energy = 3
L.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30)); sc.collection.objects.link(L)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
sc.render.resolution_x = 500; sc.render.resolution_y = 500; sc.render.filepath = out
bpy.ops.render.render(write_still=True)

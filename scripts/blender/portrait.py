# A lit portrait of a prepared audience member's head and shoulders, for the subtitles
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
c = (mn + mx) / 2
h = mx.z - mn.z
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 85
# a little from the side and above, framing the head with some collar
look = Vector((c.x, c.y, c.z - h * 0.2))
cam.location = look + Vector((h * 0.75, -h * 3.6, h * 0.3))
d = look - cam.location
cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
def light(name, kind, energy, loc, color, size=1.0):
    L = bpy.data.objects.new(name, bpy.data.lights.new(name, kind)); sc.collection.objects.link(L)
    L.data.energy = energy; L.data.color = color
    if kind == 'AREA': L.data.size = size
    L.location = look + Vector(loc)
    L.rotation_euler = (look - L.location).to_track_quat('-Z', 'Y').to_euler()
light('key', 'AREA', 14 * h * h * 25, (-h * 2.2, -h * 2.6, h * 1.6), (1.0, 0.82, 0.62), h * 1.5)
light('rim', 'AREA', 22 * h * h * 25, (h * 2.4, h * 2.2, h * 1.2), (1.0, 0.55, 0.35), h)
light('fill', 'AREA', 3 * h * h * 25, (h * 2.5, -h * 3, -h * 0.4), (0.5, 0.55, 0.8), h * 2)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[1].default_value = 0.08
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
sc.render.film_transparent = True
sc.view_settings.view_transform = 'AgX'
sc.render.resolution_x = 320; sc.render.resolution_y = 320; sc.render.filepath = out
bpy.ops.render.render(write_still=True)

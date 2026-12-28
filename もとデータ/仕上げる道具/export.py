"""blender/ の .blend から、仕上げる前の glb を書き出す。Blender 4.2 で動かす。
  blender -b ../blender/room.blend --python export.py -- 出力フォルダ
  blender -b ../blender/muse.blend --python export.py -- 出力フォルダ
  blender -b ../blender/props.blend --python export.py -- 出力フォルダ
room.blend は room.glb、muse.blend は muse.glb、props.blend は小物ごとの glb になる。
Python のモジュール（pip の bpy 4.2）で動かす時は、最後に .blend を書く: python3.11 export.py 出力フォルダ ../blender/room.blend"""
import bpy, os, sys

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
out = os.path.abspath(a[0])
if len(a) > 1:
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(a[1]))
os.makedirs(out, exist_ok=True)
kind = os.path.splitext(os.path.basename(bpy.data.filepath))[0]


def write(name, objs, **more):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True, export_yup=True, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_image_format='AUTO', export_vertex_color='MATERIAL', **more)
    print('書き出し:', name)


def family(o):
    return [o] + [c for k in o.children for c in family(k)]


if kind == 'room':                                      # layout が部屋の全体。ほかの集まりは、部品ごとの置き場
    for c in bpy.context.view_layer.layer_collection.children:
        c.exclude = c.name != 'layout'
    bpy.context.view_layer.update()
    write('room', list(bpy.data.collections['layout'].objects), export_apply=True, export_animations=False)
elif kind == 'muse':
    write('muse', [o for o in bpy.context.view_layer.objects if o.type in ('ARMATURE', 'MESH')], export_apply=False, export_attributes=True, export_extras=True, export_skins=True,
          export_morph=True, export_morph_normal=True, export_animations=True, export_animation_mode='ACTIONS')
elif kind == 'props':
    for o in [o for o in bpy.context.view_layer.objects if not o.parent and o.children]:
        write(o.name, family(o), export_apply=False, export_animations=False, export_extras=True, export_morph=True, export_morph_normal=True)
else:
    print('この .blend の書き出しは入っていません:', kind)

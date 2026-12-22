"""Run with Blender -b --python this_file -- sports.glb suv.glb output_dir."""
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector


def trim(obj, positive):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.x > 0) != positive], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    assert obj.data.polygons and all((v.co.x > 0) == positive for v in obj.data.vertices)


def pivot(obj):
    coords = [v.co for v in obj.data.vertices]
    centre = Vector([(min(c[k] for c in coords) + max(c[k] for c in coords))/2 for k in range(3)])
    for v in obj.data.vertices:
        v.co -= centre
    obj.location = centre
    obj.data.update()


def export(path):
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_animations=False)


def prepare(source, key, width, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    objects = list(bpy.context.scene.objects)
    assert len(objects) == 4 and all(o.type == 'MESH' and o.parent is None for o in objects)
    body, = (o for o in objects if 'Wheel' not in o.name)
    rear, = (o for o in objects if 'BackWheels' in o.name)
    front_left, = (o for o in objects if 'FrontLeftWheel' in o.name)
    front_right, = (o for o in objects if 'FrontRightWheel' in o.name)
    rear_right = rear.copy()
    rear_right.data = rear.data.copy()
    bpy.context.collection.objects.link(rear_right)
    trim(rear, True)
    trim(rear_right, False)
    body.name = 'body'
    points = [v.co for o in objects for v in o.data.vertices]
    xmin, xmax = min(v.x for v in points), max(v.x for v in points)
    ymin, ymax = min(v.y for v in points), max(v.y for v in points)
    zmin = min(v.z for v in points)
    ns = width/(xmax-xmin)
    for o in [*objects, rear_right]:
        for v in o.data.vertices:
            v.co.x = (v.co.x - (xmin+xmax)/2)*ns
            v.co.y -= (ymin+ymax)/2
            v.co.z -= zmin
        o.data.update()
    for name, obj in zip(('wheel_fl','wheel_fr','wheel_rl','wheel_rr'),
                         (front_left,front_right,rear,rear_right)):
        obj.name = name
        pivot(obj)
    for old, new in [('White','paint'),('Headlights','headlight'),('TailLights','taillight')]:
        bpy.data.materials[old].name = new
    paint = bpy.data.materials['paint'].node_tree.nodes.get('Principled BSDF')
    paint.inputs['Roughness'].default_value = .34
    paint.inputs['Metallic'].default_value = .18
    export(output/f'{key}.glb')
    # Split materials so small light and window geometry survives reduction.
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    for obj in list(bpy.context.scene.objects):
        # Body skins and wheels are the heavy pieces. Preserve tiny detail meshes.
        if len(obj.data.polygons) <= 110:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.00001)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
        reduction = obj.modifiers.new('Far LOD','DECIMATE')
        reduction.ratio = .35
        bpy.ops.object.modifier_apply(modifier=reduction.name)
    export(output/f'{key}-far.glb')


sports, suv, output = map(Path, sys.argv[sys.argv.index('--') + 1:])
output.mkdir(parents=True, exist_ok=True)
prepare(sports, 'quaternius-sport', 1.87, output)
prepare(suv, 'quaternius-suv', 1.90, output)

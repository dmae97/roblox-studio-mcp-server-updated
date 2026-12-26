#!/usr/bin/env python3
"""Render exact 1:1 Cycles showcase of certified sword-wielding R15 NPC blueprints."""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--samples", type=int, default=48)
    return parser.parse_args(argv)


# Exact right-handed coordinate conversion: Roblox (X right, Y up, -Z forward) -> Blender (X right, Y forward, Z up)
M_RB = Matrix(
    (
        (1.0, 0.0, 0.0, 0.0),
        (0.0, 0.0, -1.0, 0.0),
        (0.0, 1.0, 0.0, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    )
)


def cf12_to_roblox_matrix(c):
    return Matrix(
        (
            (c[3], c[4], c[5], c[0]),
            (c[6], c[7], c[8], c[1]),
            (c[9], c[10], c[11], c[2]),
            (0.0, 0.0, 0.0, 1.0),
        )
    )


def roblox_cf_to_blender(cframe12, place_offset_rb=(0.0, 0.0, 0.0), yaw_rad=0.0):
    m_local = cf12_to_roblox_matrix(cframe12)
    m_yaw = Euler((0.0, yaw_rad, 0.0), "YXZ").to_matrix().to_4x4()
    m_trans = Matrix.Translation(Vector(place_offset_rb))
    m_rb_world = m_trans @ m_yaw @ m_local
    return M_RB @ m_rb_world


def make_material(name, rgb255, material_kind, transparency=0.0, reflectance=0.0):
    key = f"{name}_{material_kind}_{rgb255[0]}_{rgb255[1]}_{rgb255[2]}_{transparency:.2f}"
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    mat = bpy.data.materials.new(name=key)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    r, g, b = [max(0.0, min(1.0, v / 255.0)) ** 2.2 for v in rgb255]

    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    if material_kind == "Neon":
        bsdf.inputs["Roughness"].default_value = 0.15
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (r, g, b, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 6.5
    elif material_kind == "Metal":
        bsdf.inputs["Metallic"].default_value = 0.88
        bsdf.inputs["Roughness"].default_value = max(0.14, 0.34 - reflectance * 0.6)
    elif material_kind == "Fabric":
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.82
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = 0.4
    elif material_kind == "Glass":
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.08
        if "Transmission Weight" in bsdf.inputs:
            bsdf.inputs["Transmission Weight"].default_value = 0.72
        bsdf.inputs["Alpha"].default_value = max(0.25, 1.0 - transparency)
    else:
        bsdf.inputs["Metallic"].default_value = 0.08
        bsdf.inputs["Roughness"].default_value = 0.42
        if transparency > 0.0:
            bsdf.inputs["Alpha"].default_value = max(0.0, 1.0 - transparency)
    return mat


def create_roblox_primitive(name, class_name, shape, size_rb, mat, world_matrix):
    # Mesh is built directly in Roblox local axes (X right, Y up, Z back) because world_matrix applies M_RB on the left.
    sx, sy, sz = size_rb[0], size_rb[1], size_rb[2]
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()

    if class_name == "WedgePart":
        # Roblox WedgePart: flat bottom (-Y), vertical back (+Z), sloped front facing -Z up to (+Z, +Y).
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        v0 = bm.verts.new((-hx, -hy, -hz))
        v1 = bm.verts.new((hx, -hy, -hz))
        v2 = bm.verts.new((hx, -hy, hz))
        v3 = bm.verts.new((-hx, -hy, hz))
        v4 = bm.verts.new((-hx, hy, hz))
        v5 = bm.verts.new((hx, hy, hz))
        bm.faces.new((v0, v1, v2, v3))
        bm.faces.new((v3, v2, v5, v4))
        bm.faces.new((v0, v4, v5, v1))
        bm.faces.new((v0, v3, v4))
        bm.faces.new((v1, v5, v2))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    elif shape == "Ball":
        r = min(sx, sy, sz) * 0.5
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=r)
        bmesh.ops.scale(bm, vec=(sx / (2 * r), sy / (2 * r), sz / (2 * r)), verts=bm.verts)
    elif shape == "Cylinder":
        # Roblox Cylinder axis is local X
        r = min(sy, sz) * 0.5
        rot_y = Matrix.Rotation(math.pi * 0.5, 4, "Y")
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=24,
            radius1=r,
            radius2=r,
            depth=sx,
            matrix=rot_y,
        )
    else:
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        bev = min(0.024, min(sx, sy, sz) * 0.14)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bev, segments=2, affect="EDGES", clamp_overlap=True)

    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = shape in ("Ball", "Cylinder")

    obj = bpy.data.objects.new(name, mesh)
    obj.matrix_world = world_matrix
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def build_stage():
    # Sleek reflective dark arena floor
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=24.0, depth=0.4, location=(0, 0, -0.2))
    floor = bpy.context.active_object
    floor.name = "ArenaStage"
    fmat = bpy.data.materials.new("StageDark")
    fmat.use_nodes = True
    bsdf = fmat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.015, 0.02, 0.038, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.25
    bsdf.inputs["Roughness"].default_value = 0.22
    floor.data.materials.append(fmat)

    ring_specs = [
        (3.8, 0.055, (0, 229, 255)),
        (7.4, 0.06, (168, 85, 247)),
        (10.8, 0.05, (255, 196, 64)),
    ]
    for idx, (radius, tube, rgb) in enumerate(ring_specs):
        bpy.ops.mesh.primitive_torus_add(
            major_segments=96,
            minor_segments=16,
            major_radius=radius,
            minor_radius=tube,
            location=(0, 0, 0.02 + idx * 0.004),
        )
        ring = bpy.context.active_object
        ring.name = f"StageRing_{idx}"
        ring.data.materials.append(make_material(f"Ring_{idx}", rgb, "Neon"))

    pedestal_specs = [
        (0.0, 0.0, 1.75, (0, 229, 255)),
        (-5.9, 2.2, 1.55, (192, 118, 255)),
        (5.9, 2.2, 1.55, (255, 196, 48)),
    ]
    for idx, (px, pz, rad, rgb) in enumerate(pedestal_specs):
        # Convert Roblox (px, 0, pz) -> Blender (px, -pz, 0)
        bpy.ops.mesh.primitive_torus_add(
            major_segments=64,
            minor_segments=12,
            major_radius=rad,
            minor_radius=0.045,
            location=(px, -pz, 0.03),
        )
        pad = bpy.context.active_object
        pad.name = f"PadRing_{idx}"
        pad.data.materials.append(make_material(f"Pad_{idx}", rgb, "Neon"))


def spawn_npc_spec(npc_spec, place_offset_rb, yaw_rad):
    prefix = npc_spec["name"]
    for p in npc_spec["parts"]:
        if float(p.get("transparency", 0.0)) >= 0.99:
            continue
        mat = make_material(f"{prefix}_{p['name']}", p["color"], p["material"], p.get("transparency", 0.0))
        wm = roblox_cf_to_blender(p["worldCFrame"]["cframe12"], place_offset_rb, yaw_rad)
        create_roblox_primitive(f"{prefix}_{p['name']}", p.get("className", "Part"), p.get("shape", "Block"), p["size"], mat, wm)

    for a in npc_spec["accessories"]:
        mat = make_material(
            f"{prefix}_{a['name']}",
            a["color"],
            a["material"],
            a.get("transparency", 0.0),
            a.get("reflectance", 0.0),
        )
        wm = roblox_cf_to_blender(a["worldCFrame"]["cframe12"], place_offset_rb, yaw_rad)
        create_roblox_primitive(
            f"{prefix}_{a['name']}",
            a.get("className", "Part"),
            a.get("shape", "Block"),
            a["size"],
            mat,
            wm,
        )


def setup_lighting_and_camera():
    world = bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.014, 0.018, 0.035, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    def add_area_light(name, loc, target, energy, color, size):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(lobj)

    add_area_light("KeyLight", (6.5, 11.5, 10.5), (0.0, 0.0, 3.0), 1950.0, (0.94, 0.97, 1.0), 6.0)
    add_area_light("FillLight", (-10.0, 9.0, 6.2), (0.0, 0.0, 2.8), 780.0, (0.68, 0.78, 1.0), 7.5)
    add_area_light("RimLightCyan", (-7.0, -9.5, 7.5), (0.0, 0.0, 3.2), 1450.0, (0.28, 0.88, 1.0), 5.5)
    add_area_light("RimLightGold", (8.5, -9.5, 7.0), (0.0, 0.0, 3.0), 1150.0, (1.0, 0.74, 0.36), 5.5)

    # Characters face Roblox -Z -> Blender +Y, so camera sits at +Y looking toward -Y for crisp front hero view.
    cam_pos = Vector((0.35, 19.4, 5.55))
    cam_target = Vector((-0.55, -0.5, 3.15))
    cam_data = bpy.data.cameras.new("ShowcaseCamera")
    cam_data.lens = 36.0
    cam_obj = bpy.data.objects.new("ShowcaseCamera", cam_data)
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj


def configure_render(output_path, samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = os.path.abspath(output_path)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.35


def main():
    args = parse_args()
    with open(args.input, "r", encoding="utf-8") as f:
        payload = json.load(f)

    clear_scene()
    build_stage()

    specs = payload.get("npcs", [])
    placements = [
        ((0.0, 0.0, 0.0), -0.38),
        ((-5.9, 0.0, 2.2), -0.45),
        ((5.9, 0.0, 2.2), 0.30),
    ]
    for idx, npc_spec in enumerate(specs[:3]):
        offset_rb, yaw = placements[idx]
        spawn_npc_spec(npc_spec, offset_rb, yaw)

    setup_lighting_and_camera()
    configure_render(args.output, args.samples)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED_OK {args.output}")


if __name__ == "__main__":
    main()

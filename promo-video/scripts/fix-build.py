import io
import sys

path = 'src/scenes/BuildScene.tsx'
s = io.open(path, encoding='utf-8').read()

replacements = [
    ("  sky.addColorStop(0, '#050816');\n  sky.addColorStop(0.45, '#101d38');\n  sky.addColorStop(0.78, '#1d3150');\n  sky.addColorStop(1, '#0a1420');",
     "  sky.addColorStop(0, '#03050c');\n  sky.addColorStop(0.45, '#0a1424');\n  sky.addColorStop(0.78, '#14263c');\n  sky.addColorStop(1, '#060c14');"),
    ("moonGlow.addColorStop(0, 'rgba(214, 236, 255, 0.55)');",
     "moonGlow.addColorStop(0, 'rgba(214, 236, 255, 0.42)');"),
    ("""    const vista = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 6.8),
      new THREE.MeshBasicMaterial({ map: makeVistaTexture(), transparent: true, opacity: 0.92 })
    );
    vista.position.set(2.2, 3.2, -4.9);
    scene.add(vista);""",
     """    const vista = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 9.2),
      new THREE.MeshBasicMaterial({ map: makeVistaTexture() })
    );
    vista.position.set(2.2, 3.4, -7.6);
    scene.add(vista);"""),
    ("""    const portalLight = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 6.4),
      new THREE.MeshBasicMaterial({
        color: '#bdf4ff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    portalLight.position.set(SEAM_X, 3.2, WALL_Z - 0.03);
    scene.add(portalLight);

""", ""),
    ("""    // Dark trees in the real world, for parallax.
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#141d24', roughness: 1 });
    const leafMaterial = new THREE.MeshStandardMaterial({ color: '#173a34', roughness: 0.95 });
    [
      [0.3, -4.1, 1.0],
      [4.4, -4.3, 1.15],
      [1.1, -5.6, 0.85],
    ].forEach(([x, z, scale]) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      tree.scale.setScalar(scale);
      tree.add(box(0.4, 3.1, 0.4, trunkMaterial, 0, 1.55, 0));
      tree.add(box(2.2, 1.1, 2.2, leafMaterial, 0, 3.5, 0));
      tree.add(box(1.6, 0.9, 1.6, leafMaterial, 0.6, 4.2, 0.3));
      tree.add(box(1.4, 0.8, 1.4, leafMaterial, -0.5, 4.0, -0.2));
      scene.add(tree);
    });

""", ""),
    ("""    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 7),
      new THREE.MeshStandardMaterial({
        map: repeatTexture(grassGroundTexture(), 4, 4),
        color: '#4f6b7d',
        roughness: 1,
      })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(2.2, 0.002, -4.8);
    scene.add(grass);""",
     """    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 11),
      new THREE.MeshStandardMaterial({
        map: repeatTexture(grassGroundTexture(), 5, 5),
        color: '#3c5568',
        roughness: 1,
      })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(2.2, 0.002, -5.6);
    scene.add(grass);"""),
    ("""    const worldGlow = glowSprite('#9fd7ff', 6, 0.22);
    worldGlow.position.set(SEAM_X, 2.6, WALL_Z - 0.4);
    scene.add(worldGlow);""",
     """    const worldGlow = glowSprite('#9fd7ff', 3.4, 0.12);
    worldGlow.position.set(SEAM_X, 2.8, WALL_Z - 0.6);
    scene.add(worldGlow);"""),
    ("""      edgeMaterial.opacity = edgeOpacity;
      seamMaterial.opacity = 0.35 + crack * 0.5;
      seam.scale.x = 1 + crack * 2;
      seam.scale.y = 0.75 + crack * 0.25;
      seamGlow.scale.setScalar(1.1 + crack * 2 + open * 3);
      (seamGlow.material as THREE.SpriteMaterial).opacity = 0.14 + crack * 0.4;
      seamLight.intensity = crack * 2.4 + open * 3;
      portalLight.material.opacity = open * 0.35;
      portalLight.scale.set(1 + open * 0.3, 1, 1);
      worldGlow.scale.setScalar(5 + open * 3);
      (worldGlow.material as THREE.SpriteMaterial).opacity = 0.16 + open * 0.24;
      edgeRingMaterial.opacity = 0.16 + open * 0.3;""",
     """      edgeMaterial.opacity = edgeOpacity;
      const seamFade = 1 - open * 0.92;
      seamMaterial.opacity = (0.35 + crack * 0.5) * seamFade;
      seam.scale.x = (1 + crack * 2) * seamFade;
      seam.scale.y = 0.75 + crack * 0.25;
      seamGlow.scale.setScalar((1.1 + crack * 2) * (1 - open * 0.75));
      (seamGlow.material as THREE.SpriteMaterial).opacity = (0.14 + crack * 0.4) * (1 - open * 0.85);
      seamLight.intensity = (crack * 2.4 + open * 0.8) * (1 - open * 0.8);
      worldGlow.scale.setScalar(2.6 + open * 1.6);
      (worldGlow.material as THREE.SpriteMaterial).opacity = (0.08 + open * 0.08) * (1 - seg(t, 4.8, 5.8));
      edgeRingMaterial.opacity = 0.16 + open * 0.25;"""),
    ("slashLineMaterial.opacity = slashFade * 0.9;", "slashLineMaterial.opacity = slashFade * 0.7;"),
    ("(slashGlow.material as THREE.SpriteMaterial).opacity = slashFade * 0.55;",
     "(slashGlow.material as THREE.SpriteMaterial).opacity = slashFade * 0.32;"),
    ("""        [3.55, -2.7],
        [4.3, -3.5],
        [6.9, -4.05],
      ]);""",
     """        [3.55, -2.7],
        [4.3, -3.6],
        [6.9, -5.25],
      ]);"""),
    ("""      const swordGroup = armor.pieces.sword[0];
      swordGroup.rotation.x = -0.95 + slash * 0.75 + leap * -0.3;
      swordGroup.rotation.z = -0.25 + slash * 0.1;""",
     """      const swordGroup = armor.pieces.sword[0];
      swordGroup.rotation.x = kf(t, [
        [0, -0.3],
        [2.3, -0.3],
        [2.48, -0.1],
        [2.62, 0.55],
        [2.95, -0.25],
        [3.15, -0.2],
        [3.5, 1.05],
        [4.15, 0.15],
        [4.5, -0.3],
        [6.9, -0.3],
      ]);
      swordGroup.rotation.z = -0.18 + slash * 0.08;"""),
    ("legL: { swing: stride + leap * 0.5, bend: -leap * 1.2, length: 1 - leap * 0.1 },",
     "legL: { swing: stride + leap * 0.5, bend: Math.max(0, -stride) * 0.9 - leap * 1.2, length: 1 - leap * 0.1 },"),
    ("legR: { swing: -stride + leap * 0.55, bend: -leap * 1.25, length: 1 - leap * 0.1 },",
     "legR: { swing: -stride + leap * 0.55, bend: Math.max(0, stride) * 0.9 - leap * 1.25, length: 1 - leap * 0.1 },"),
    ("lean: 0.22 * run + leap * 0.12,", "lean: 0.32 * run + leap * 0.12,"),
    ("""      const camZ = kf(t, [
        [0, 7.4],
        [2.3, 5.5],
        [3.3, 4.2],
        [4.3, 1.7],
        [6.9, 0.7],
      ]);""",
     """      const camZ = kf(t, [
        [0, 7.4],
        [2.3, 5.5],
        [3.3, 4.2],
        [4.3, 1.5],
        [5.2, -1.4],
        [6.9, -3.0],
      ]);"""),
    ("""      const camY = kf(t, [
        [0, 2.15],
        [2.3, 2.05],
        [3.3, 2.5],
        [4.3, 2.0],
        [6.9, 1.85],
      ]);""",
     """      const camY = kf(t, [
        [0, 2.15],
        [2.3, 2.05],
        [3.3, 2.5],
        [4.3, 2.0],
        [5.2, 1.9],
        [6.9, 1.75],
      ]);"""),
    ("""      const camX = kf(t, [
        [0, -0.8],
        [2.3, 0.3],
        [3.3, 1.25],
        [4.3, 1.75],
        [6.9, 1.55],
      ]);""",
     """      const camX = kf(t, [
        [0, -0.8],
        [2.3, 0.3],
        [3.3, 1.25],
        [4.3, 1.75],
        [5.2, 1.85],
        [6.9, 1.9],
      ]);"""),
    ("""      const lookZ = kf(t, [
        [0, -0.8],
        [2.3, -2.3],
        [3.4, -3.2],
        [4.3, -4.0],
        [6.9, -5.5],
      ]);""",
     """      const lookZ = kf(t, [
        [0, -0.8],
        [2.3, -2.3],
        [3.4, -3.2],
        [4.3, -4.2],
        [5.2, -4.9],
        [6.9, -6.4],
      ]);"""),
    ("""      const lookY = kf(t, [
        [0, 1.25],
        [2.3, 1.65],
        [3.4, 2.4],
        [4.3, 1.45],
        [6.9, 1.15],
      ]);""",
     """      const lookY = kf(t, [
        [0, 1.25],
        [2.3, 1.65],
        [3.4, 2.4],
        [4.3, 1.45],
        [5.2, 1.3],
        [6.9, 1.1],
      ]);"""),
    ("const flash = seg(time, 2.5, 2.58) * (1 - seg(time, 2.58, 2.95)) * 0.55;",
     "const flash = seg(time, 2.5, 2.58) * (1 - seg(time, 2.58, 2.95)) * 0.28;"),
]

for old, new in replacements:
    count = s.count(old)
    if count != 1:
        print('REPLACEMENT COUNT', count, 'FOR:', old[:70].replace('\n', ' / '))
        sys.exit(1)
    s = s.replace(old, new)

io.open(path, 'w', encoding='utf-8').write(s)
print('done')

import io
import sys

path = 'src/scenes/BuildScene.tsx'
s = io.open(path, encoding='utf-8').read()

replacements = [
    ("""    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.004, 1);
    scene.add(floor);""",
     """    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 12.6),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.004, 3.7);
    scene.add(floor);"""),
    ("""      const camZ = kf(t, [
        [0, 7.4],
        [2.3, 5.5],
        [3.3, 4.2],
        [4.3, 1.5],
        [5.2, -1.4],
        [6.9, -3.0],
      ]);""",
     """      const camZ = kf(t, [
        [0, 7.4],
        [2.3, 5.5],
        [3.3, 4.2],
        [4.3, 1.5],
        [5.2, 0.9],
        [6.9, 0.4],
      ]);"""),
    ("""      const camY = kf(t, [
        [0, 2.15],
        [2.3, 2.05],
        [3.3, 2.5],
        [4.3, 2.0],
        [5.2, 1.9],
        [6.9, 1.75],
      ]);""",
     """      const camY = kf(t, [
        [0, 2.15],
        [2.3, 2.05],
        [3.3, 2.5],
        [4.3, 2.0],
        [5.2, 1.85],
        [6.9, 1.7],
      ]);"""),
    ("""      const lookZ = kf(t, [
        [0, -0.8],
        [2.3, -2.3],
        [3.4, -3.2],
        [4.3, -4.2],
        [5.2, -4.9],
        [6.9, -6.4],
      ]);""",
     """      const lookZ = kf(t, [
        [0, -0.8],
        [2.3, -2.3],
        [3.4, -3.2],
        [4.3, -4.2],
        [5.2, -5.0],
        [6.9, -6.3],
      ]);"""),
]

for old, new in replacements:
    count = s.count(old)
    if count != 1:
        print('REPLACEMENT COUNT', count, 'FOR:', old[:70].replace('\n', ' / '))
        sys.exit(1)
    s = s.replace(old, new)

io.open(path, 'w', encoding='utf-8').write(s)
print('done')

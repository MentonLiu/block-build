// 按深度排序绘制等距方块，开始页无需加载原版材质包或 WebGL。
export function island(kind: number) {
  const faces: { d: number; svg: string }[] = [];
  const project = (x: number, y: number, z: number) => [240 + (x - z) * 11, 176 + (x + z) * 5.5 - y * 11];
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) => {
    const points = [
      project(x, y + h, z),
      project(x + w, y + h, z),
      project(x + w, y + h, z + d),
      project(x, y + h, z + d),
      project(x + w, y, z),
      project(x + w, y, z + d),
      project(x, y, z + d),
    ];
    const face = (indices: number[], brightness: number) => {
      const color = c.match(/../g)!.map((v) => Math.min(255, Math.round(parseInt(v, 16) * brightness)));
      const fill = "rgb(" + color.join(",") + ")";
      return (
        '<polygon points="' +
        indices.map((i) => points[i].join(",")).join(" ") +
        '" fill="' +
        fill +
        '" stroke="' +
        fill +
        '" stroke-width=".5"/>'
      );
    };
    faces.push({
      d: x + z + y * 0.3 + (w + d) * 0.5,
      svg: face([0, 1, 2, 3], 1.1) + face([1, 2, 5, 4], 0.68) + face([2, 3, 6, 5], 0.9),
    });
  };
  for (let x = -8; x < 8; x++)
    for (let z = -8; z < 8; z++) {
      const r = x * x + z * z;
      if (r > 86 + Math.sin(x * 21 + z) * 6) continue;
      const noise = Math.abs(Math.sin(x * 71 + z * 23));
      const sea = kind === 1 ? z > 4 || x > 5 : z > 6;
      const h = Math.ceil(1.6 + noise * 2 + Math.max(0, 1 - r / 64));
      block(x, -h, z, 1, h - 0.5, 1, noise > 0.5 ? "707a92" : "85899c");
      block(
        x,
        -0.5,
        z,
        1,
        sea ? 0.28 : 0.5,
        1,
        sea
          ? noise > 0.6
            ? "64dcea"
            : "4dc8e4"
          : x >= 0 && x < 2 && z > 1
            ? "f3c982"
            : noise > 0.6
              ? "95ce73"
              : "82c566",
      );
    }
  function tree(x: number, z: number, k: number) {
    block(x, 0, z, 0.6, 2, 0.6, "86543d");
    for (let i = 0; i < 3; i++)
      block(
        x - 1 + i * 0.4,
        1.5 + i * k,
        z - 1 + i * 0.4,
        2.6 - i * 0.8,
        k,
        2.6 - i * 0.8,
        ["257764", "299574", "4cba77"][i],
      );
  }
  for (const [x, z, h] of [
    [-5, -3, 1.8],
    [-6, 1, 1.25],
    [-4, 4, 1],
    [3, -5, 1.6],
    [5, -3, 1.3],
    [5, 3, 0.85],
  ])
    tree(x, z, h);
  if (kind === 1) {
    for (let i = 0; i < 4; i++) {
      const w = 5 - i * 0.6;
      block(-w / 2, i * 2, -w / 2, w, 2, w, i % 2 ? "ee6252" : "f7f4df");
    }
    block(-2.3, 8, -2.3, 4.6, 0.55, 4.6, "294569");
    block(-1.45, 8.55, -1.45, 2.9, 2.2, 2.9, "ffcd52");
    block(-2, 10.75, -2, 4, 0.7, 4, "263e63");
    block(-1.3, 11.45, -1.3, 2.6, 0.7, 2.6, "de5146");
  } else if (kind === 2) {
    for (let j = 0; j < 2; j++) {
      const a = 3 - j;
      block(-a - 0.5, j * 5, -a - 0.5, 2 * a + 1, 0.65, 2 * a + 1, "a8b2c9");
      for (const x of [-a, a - 1]) for (const z of [-a, a - 1]) block(x, j * 5 + 0.65, z, 1, 3, 1, "d63d32");
      for (let i = 0; i < 4; i++) {
        const w = a + 1.7 - i * 0.85;
        block(-w, j * 5 + 3.6 + i * 0.6, -w, w * 2, 0.64, w * 2, i === 0 ? "efac47" : "264865");
      }
    }
    block(-0.35, 10, -0.35, 0.7, 2, 0.7, "ffbf53");
  } else {
    block(-3.5, 0, -3.5, 7, 4.5, 6.5, "efb775");
    for (const x of [-3.5, 3]) for (const z of [-3.5, 2.55]) block(x, 0, z, 0.55, 4.5, 0.55, "874d38");
    for (const x of [-2.6, 1.55]) block(x, 1.45, 3, 1.2, 1.5, 0.1, "81d7f4");
    for (const z of [-2.3, 0.3]) block(3.5, 1.4, z, 0.1, 1.5, 1.5, "a2e7f4");
    block(-0.5, 0, 3, 1.45, 2.8, 0.15, "714439");
    for (let i = 0; i < 5; i++) {
      const a = 4.6 - i;
      block(-a, 4 + i * 0.76, -4.35, a * 2, 0.8, 8.15, i % 2 ? "df5743" : "f47550");
    }
    block(2, 6, -2.5, 1.15, 2.7, 1.15, "6b6679");
    block(1.85, 8.65, -2.65, 1.45, 0.5, 1.45, "9998a8");
    block(2.2, 9.7, -2.1, 0.8, 0.8, 0.8, "e5f1ff");
    block(2.6, 11, -2.6, 1, 1, 1, "eef6ff");
  }
  return (
    '<svg aria-hidden="true" viewBox="0 0 480 335">' +
    faces
      .sort((a, b) => a.d - b.d)
      .map((f) => f.svg)
      .join("") +
    "</svg>"
  );
}

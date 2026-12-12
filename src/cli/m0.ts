import { exportFixture } from "../export-mct/export.js";
import { fixtures } from "../export-mct/fixtures.js";

for (const name of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
  const report = await exportFixture(name, "out");
  const { solid, air, void: untouched } = report.counts;
  console.log(`${name} ${report.size.join("×")}  solid=${solid} air=${air} void=${untouched}`);
  console.log(`JSON + JS verified, byteIdentical=${report.byteIdentical}  out/${name}/output.mcstructure`);
}

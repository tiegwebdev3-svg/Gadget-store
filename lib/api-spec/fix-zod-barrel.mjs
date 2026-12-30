import { writeFile } from "node:fs/promises";

const generatedBarrel = `export * from "./generated/api";\nexport * as ApiTypes from "./generated/types";\n`;
await writeFile(new URL("../api-zod/src/index.ts", import.meta.url), generatedBarrel);

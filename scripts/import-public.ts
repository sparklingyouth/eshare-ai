import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { normalizeCsv, readCsv } from "../lib/public-csv";

const input = process.argv[2] ?? "data/전국공공시설개방정보표준데이터.csv";
const output = process.argv[3] ?? "data/public-facilities.json";
const { rows, encoding } = readCsv(readFileSync(input));
const { facilities, stats } = normalizeCsv(rows);
writeFileSync(output + ".tmp", JSON.stringify(facilities), "utf8");
renameSync(output + ".tmp", output);
console.log(JSON.stringify({ encoding, output, ...stats }, null, 2));

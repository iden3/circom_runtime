#!/usr/bin/env node
/*

Copyright 2020 0KIMS association.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

*/

import fs from "fs";
import { parseArgs } from "util";

import WitnessCalculatorBuilder from "./js/witness_calculator.js";
import { utils } from "ffjavascript";

// The package.json of this package, and not the one of the directory where the command runs
const pkg = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const version = pkg.version;

const usage = `calcwit -w [wasm file] -i [input file JSON] -o [output file .json|.wtns|.bin]

Options:
  -w, --wasm     The circuit, compiled to wasm         [default: "circuit.wasm"]
  -i, --input    The input signals, in JSON              [default: "input.json"]
  -o, --output   The witness: as JSON when the name ends
                 in .json, and in binary if not         [default: "witness.bin"]
  -h, --help     Show help
      --version  Show version number

The binary output of a circuit compiled with circom 2 is a wtns file, which is
what snarkjs reads. With a circuit of circom 1 it is the values alone.

Copyright (C) 2018  0kims association
    This program comes with ABSOLUTELY NO WARRANTY;
    This is free software, and you are welcome to redistribute it
    under certain conditions; see the COPYING file in the official
    repo directory at  https://github.com/iden3/circom `;


async function run() {

    const { values: argv } = parseArgs({
        options: {
            wasm: { type: "string", short: "w", default: "circuit.wasm" },
            input: { type: "string", short: "i", default: "input.json" },
            output: { type: "string", short: "o", default: "witness.bin" },
            help: { type: "boolean", short: "h" },
            version: { type: "boolean" }
        }
    });

    if (argv.help) {
        console.log(usage);
        return;
    }
    if (argv.version) {
        console.log(version);
        return;
    }

    const inputFileName = argv.input;
    const outputFileName = argv.output;
    const wasmFileName = argv.wasm;

    const input = utils.unstringifyBigInts(JSON.parse(await fs.promises.readFile(inputFileName, "utf8")));
    const wasm = await fs.promises.readFile(wasmFileName);

    const wc = await WitnessCalculatorBuilder(wasm);

    const outputExtension = outputFileName.split(".").pop();

    if (outputExtension === "json") {
        const w = await wc.calculateWitness(input);

        await fs.promises.writeFile(outputFileName, JSON.stringify(utils.stringifyBigInts(w), null, 1));

    } else {
        // The calculator of circom 2 gives the wtns file. The one of circom 1 only has the values
        const w = (wc.circom_version() == 1) ? await wc.calculateBinWitness(input) : await wc.calculateWTNSBin(input);

        await fs.promises.writeFile(outputFileName, w);
    }


}


run().catch((err) => {
    // The message, and not the stack of an error that nothing handles
    console.error("calcwit: " + err.message);
    if (typeof err.code === "string" && err.code.startsWith("ERR_PARSE_ARGS")) {
        console.error("Run \"calcwit --help\" to see the options.");
    }
    process.exitCode = 1;
});

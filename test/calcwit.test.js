import { strict as assert } from "assert";
import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

import { WitnessCalculatorBuilder } from "../main.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const calcwit = path.join(root, "calcwit.js");
const wasmFile = path.join(root, "test", "circuit", "circuit_js", "circuit.wasm");
const inputFile = path.join(root, "test", "circuit", "input.json");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

describe("calcwit command", function () {
    this.timeout(60000);

    let dir;

    // The command runs in a directory that is not the one of the package, as it does when
    // the package is installed in a project
    function run(...args) {
        return new Promise((resolve) => {
            execFile(process.execPath, [calcwit, ...args], { cwd: dir }, (err, stdout, stderr) => {
                resolve({ code: err ? err.code : 0, stdout, stderr });
            });
        });
    }

    async function witness() {
        const wc = await WitnessCalculatorBuilder(fs.readFileSync(wasmFile));
        return wc.calculateWitness(JSON.parse(fs.readFileSync(inputFile, "utf8")));
    }

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "calcwit-"));
    });

    after(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it("Shows the version of the package", async () => {
        const res = await run("--version");

        assert.deepEqual(res, { code: 0, stdout: pkg.version + "\n", stderr: "" });
    });

    it("Shows the options", async () => {
        for (const opt of ["-h", "--help"]) {
            const res = await run(opt);

            assert.equal(res.code, 0);
            assert.equal(res.stderr, "");
            for (const text of ["calcwit -w", "-w, --wasm", "-i, --input", "-o, --output", "--version"]) {
                assert.ok(res.stdout.includes(text), `${opt} shows ${text}`);
            }
        }
    });

    it("Writes the witness as JSON", async () => {
        const res = await run("-w", wasmFile, "-i", inputFile, "-o", "witness.json");
        assert.deepEqual(res, { code: 0, stdout: "", stderr: "" });

        const w = JSON.parse(fs.readFileSync(path.join(dir, "witness.json"), "utf8"));
        assert.deepEqual(w, (await witness()).map((v) => v.toString()));
    });

    it("Takes the long names of the options", async () => {
        const res = await run("--wasm=" + wasmFile, "--input", inputFile, "--output", "long.json");
        assert.deepEqual(res, { code: 0, stdout: "", stderr: "" });

        assert.deepEqual(
            fs.readFileSync(path.join(dir, "long.json")),
            fs.readFileSync(path.join(dir, "witness.json"))
        );
    });

    it("Writes the witness as a wtns file", async () => {
        const res = await run("-w", wasmFile, "-i", inputFile, "-o", "witness.wtns");
        assert.deepEqual(res, { code: 0, stdout: "", stderr: "" });

        const wc = await WitnessCalculatorBuilder(fs.readFileSync(wasmFile));
        const expected = await wc.calculateWTNSBin(JSON.parse(fs.readFileSync(inputFile, "utf8")));

        const wtns = fs.readFileSync(path.join(dir, "witness.wtns"));
        assert.equal(wtns.subarray(0, 4).toString(), "wtns");
        assert.deepEqual(wtns, Buffer.from(expected));
    });

    it("Uses circuit.wasm, input.json and witness.bin when it gets no options", async () => {
        fs.copyFileSync(wasmFile, path.join(dir, "circuit.wasm"));
        fs.copyFileSync(inputFile, path.join(dir, "input.json"));

        const res = await run();
        assert.deepEqual(res, { code: 0, stdout: "", stderr: "" });

        assert.deepEqual(
            fs.readFileSync(path.join(dir, "witness.bin")),
            fs.readFileSync(path.join(dir, "witness.wtns"))
        );
    });

    it("Fails with a message when it does not know an option", async () => {
        const res = await run("--wsam", wasmFile);

        assert.equal(res.code, 1);
        assert.equal(res.stdout, "");
        assert.match(res.stderr, /^calcwit: Unknown option '--wsam'/);
        assert.match(res.stderr, /calcwit --help/);
        assert.doesNotMatch(res.stderr, /\n\s+at /, "no stack");
    });

    it("Fails with a message when a file is not there", async () => {
        const res = await run("-w", wasmFile, "-i", "nothing.json", "-o", "none.json");

        assert.equal(res.code, 1);
        assert.match(res.stderr, /^calcwit: .*nothing\.json/);
        assert.doesNotMatch(res.stderr, /\n\s+at /, "no stack");
        assert.equal(fs.existsSync(path.join(dir, "none.json")), false);
    });

    it("Fails with the error of the calculator when the input lacks a signal", async () => {
        fs.writeFileSync(path.join(dir, "short.json"), JSON.stringify({ a: 1, b: 2 }));
        const res = await run("-w", wasmFile, "-i", "short.json", "-o", "short_witness.json");

        assert.equal(res.code, 1);
        assert.match(res.stderr, /^calcwit: .*Not all inputs have been set/);
        assert.equal(fs.existsSync(path.join(dir, "short_witness.json")), false);
    });
});

import { strict as assert } from "assert";
import fs from "fs";
import path from "path";
import { createRequire } from "module";

import * as src from "../main.js";

const require = createRequire(import.meta.url);

// The build that a package gets when it loads this one with require
const cjs = require("../build/main.cjs");

// The order of the scalar field of bn128, which is the prime of the circuit of the tests
const r = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

describe("Witness calculator", function () {
    this.timeout(15000);

    const wasm = fs.readFileSync(path.join("test", "circuit", "circuit_js", "circuit.wasm"));
    const input = { a: 1, b: 2, c: 3 };

    // The output of test/circuit/circuit.circom, calculated here
    function output({ a, b, c }) {
        let v = (BigInt(a) * BigInt(a) + BigInt(b) * 2n + BigInt(c) + 3n) % r;
        for (let i = 1; i < 1000; i++) {
            v = (v * v + BigInt(b) + 4n) % r;
        }
        return v;
    }

    function fromLE(buff) {
        let v = 0n;
        for (let i = buff.length - 1; i >= 0; i--) {
            v = (v << 8n) + BigInt(buff[i]);
        }
        return v;
    }

    it("Calculates the witness of the circuit", async () => {
        const wc = await src.WitnessCalculatorBuilder(wasm);
        assert.equal(wc.circom_version(), 2);

        const w = await wc.calculateWitness(input);

        // The constant 1, the output, the 3 inputs and the 999 intermediate signals
        assert.equal(w.length, 1004);
        assert.equal(w[0], 1n);
        assert.equal(w[1], output(input));
        assert.deepEqual(w.slice(2, 5), [1n, 2n, 3n]);
        // int[0] <== a * a + b * 2 + c + 3
        assert.equal(w[5], 11n);
    });

    it("Takes the inputs as numbers, as strings and as BigInts", async () => {
        const expected = output(input);
        for (const inp of [{ a: "1", b: "2", c: "3" }, { a: 1n, b: 2n, c: 3n }, { a: "0x1", b: 2, c: 3n }]) {
            const wc = await src.WitnessCalculatorBuilder(wasm);
            const w = await wc.calculateWitness(inp);
            assert.equal(w[1], expected);
        }
    });

    it("Reduces the inputs to the field of the circuit", async () => {
        const wc = await src.WitnessCalculatorBuilder(wasm);
        const w = await wc.calculateWitness({ a: r + 1n, b: -1, c: 3 });

        assert.deepEqual(w.slice(2, 5), [1n, r - 1n, 3n]);
        assert.equal(w[1], output({ a: 1n, b: r - 1n, c: 3n }));
    });

    it("Writes the witness in the wtns format", async () => {
        const w = await (await src.WitnessCalculatorBuilder(wasm)).calculateWitness(input);
        const bin = await (await src.WitnessCalculatorBuilder(wasm)).calculateWTNSBin(input);

        const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
        assert.equal(Buffer.from(bin.subarray(0, 4)).toString(), "wtns");
        assert.equal(view.getUint32(4, true), 2, "version");
        assert.equal(view.getUint32(8, true), 2, "number of sections");

        // Section 1: the size of a value, the prime and the number of values
        const n8 = 32;
        assert.equal(view.getUint32(12, true), 1);
        assert.equal(view.getBigUint64(16, true), BigInt(4 + n8 + 4));
        assert.equal(view.getUint32(24, true), n8);
        assert.equal(fromLE(bin.subarray(28, 28 + n8)), r);
        assert.equal(view.getUint32(28 + n8, true), w.length);

        // Section 2: the values
        let p = 28 + n8 + 4;
        assert.equal(view.getUint32(p, true), 2);
        assert.equal(view.getBigUint64(p + 4, true), BigInt(n8 * w.length));
        p += 12;
        assert.equal(bin.length, p + n8 * w.length);
        for (let i = 0; i < w.length; i++) {
            assert.equal(fromLE(bin.subarray(p + i * n8, p + (i + 1) * n8)), w[i], "value " + i);
        }
    });

    it("Rejects an input that does not have all the signals", async () => {
        const wc = await src.WitnessCalculatorBuilder(wasm);

        await assert.rejects(wc.calculateWitness({ a: 1, b: 2 }), /Not all inputs have been set. Only 2 out of 3/);
    });

    it("Calculates again with the instance of another calculator", async () => {
        const wc = await src.WitnessCalculatorBuilder(wasm);
        const w = await wc.calculateWitness(input);

        const wc2 = await src.WitnessCalculatorBuilder(wc.instance);
        const other = { a: 5, b: 6, c: 7 };
        const w2 = await wc2.calculateWitness(other);

        assert.equal(w[1], output(input));
        assert.equal(w2[1], output(other));
    });

    describe("build/main.cjs", () => {
        it("Has the exports of the source", () => {
            assert.deepEqual(Object.keys(cjs).sort(), Object.keys(src).sort());
        });

        it("Calculates the witness that the source calculates", async () => {
            const w = await (await src.WitnessCalculatorBuilder(wasm)).calculateWitness(input);
            const wCjs = await (await cjs.WitnessCalculatorBuilder(wasm)).calculateWitness(input);
            assert.deepEqual(wCjs, w);

            const bin = await (await src.WitnessCalculatorBuilder(wasm)).calculateWTNSBin(input);
            const binCjs = await (await cjs.WitnessCalculatorBuilder(wasm)).calculateWTNSBin(input);
            assert.deepEqual(Buffer.from(binCjs), Buffer.from(bin));
        });
    });
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseDirections, selectDirection, directionPrompt } from "./remix-directions";

const analysis = { 主题: "早餐", 受众: "学生", 标题: "疑问句", 叙事顺序: "先问后答", 视觉特点: "俯拍" };
const directions = ["省时", "营养", "便携"].map(title => ({ title, audience: "家长", sellingPoint: title, visual: "早餐桌" }));
const raw = JSON.stringify({ analysis, directions });

test("借鉴分析五项齐备，方向不可重复或缺失", async () => {
    assert.deepEqual(await parseDirections('```json\n' + raw + '\n```', true), { analysis, directions });
    assert.equal((await parseDirections(raw, false)).analysis, undefined);
    for (const invalid of [{ directions }, { analysis, directions: [directions[0], directions[0], directions[1]] }, { analysis, directions: [{ ...directions[0], visual: ' ' }, ...directions.slice(1)] }]) {
        await assert.rejects(parseDirections(JSON.stringify(invalid), true));
    }
});

test("选择只保留指定分析，调整方向不改候选，另提排除已给出的角度", () => {
    const choice = { ...directions[0], visual: "插画" };
    const settings = { mode: 'content' as const, goal: '早餐', instruction: '', placement: 'natural' as const, skills: [], inspiration: { count: 6, aspects: [] } };
    const selected = selectDirection(settings, { analysis, directions }, choice, ['主题']);
    assert.deepEqual(selected.inspiration, { count: 6, aspects: ['主题'], analysis: { 主题: '早餐' } });
    assert.equal(selected.direction?.visual, '插画');
    assert.equal(directions[0].visual, '早餐桌');
    assert.throws(() => selectDirection(settings, { analysis, directions }, choice, []));
    assert.throws(() => selectDirection(settings, { analysis, directions }, choice, ['未知']));
    assert.match(directionPrompt(true, directions), /便携/);
});

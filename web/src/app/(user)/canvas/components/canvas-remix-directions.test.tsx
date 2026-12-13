import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasRemixDirections, RemixDirectionsContent } from "./canvas-remix-directions";

const first = { title: "周末探店", audience: "学生", sellingPoint: "平价", visual: "手绘" };
const directions = [first, { ...first, title: "午休快取" }];
const analysis = { 主题: "咖啡", 受众: "上班族", 标题: "疑问句", 叙事顺序: "先总后分", 视觉特点: "暖色" };
const props = { loading: false, onRetry() {}, onCancel() {}, onChoose() {} };
const submitDisabled = /<button[^>]*disabled[^>]*>[^<]*<span>选用方向/;

test("参考创作展示分析并默认全选，原创不要求借鉴范围", () => {
    const html = renderToStaticMarkup(<RemixDirectionsContent {...props} result={{ analysis, directions }} />);
    for (const text of [...Object.keys(analysis), ...Object.values(analysis)]) assert.ok(html.includes(text));
    assert.equal(html.match(/<input[^>]*type="checkbox"[^>]*checked/g)?.length, 5);
    assert.doesNotMatch(html, submitDisabled);
    const original = renderToStaticMarkup(<RemixDirectionsContent {...props} result={{ directions }} />);
    assert.doesNotMatch(original, /借鉴范围/);
    for (const text of [...Object.values(first), "午休快取", "另提方向", "选用方向"]) assert.ok(original.includes(text));
    assert.doesNotMatch(original, submitDisabled);
});

test("无可选借鉴项或任一方向字段为空白时禁止选用", () => {
    for (const field of Object.keys(first)) {
        const html = renderToStaticMarkup(<RemixDirectionsContent {...props} result={{ directions: [{ ...first, [field]: "  " }] }} />);
        assert.match(html, submitDisabled);
    }
    assert.match(renderToStaticMarkup(<RemixDirectionsContent {...props} result={{ analysis: {}, directions }} />), submitDisabled);
});

test("加载与报错时不能提交旧结果，失败可重试", () => {
    const loading = renderToStaticMarkup(<RemixDirectionsContent {...props} loading result={{ directions }} />);
    assert.match(loading, /正在/);
    assert.doesNotMatch(loading, /选用方向|另提方向/);
    const failed = renderToStaticMarkup(<RemixDirectionsContent {...props} error="请求失败" result={{ directions }} />);
    assert.match(failed, /请求失败.*重\s*试/);
    assert.doesNotMatch(failed, /选用方向/);
});

test("另提后即使标题相同，内容改变也重建编辑区", () => {
    const key = (visual: string) => CanvasRemixDirections({ ...props, result: { directions: [{ ...first, visual }] } }).props.children.key;
    assert.notEqual(key("手绘"), key("摄影"));
});

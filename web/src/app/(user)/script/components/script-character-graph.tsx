"use client";

import { useMemo } from "react";

import type { ScriptCharacter, ScriptScene } from "../types";

const COLORS = ["var(--brand)", "var(--mint)", "var(--lavender)", "var(--rose)", "var(--cyan)"];

export function ScriptCharacterGraph({ characters, scenes }: { characters: ScriptCharacter[]; scenes: ScriptScene[] }) {
    const { nodes, edges } = useMemo(() => {
        const named = characters.filter((character) => character.name.trim()).slice(0, 8);
        const index = new Map(named.map((character, position) => [character.name.trim(), position]));
        const counts = new Map<string, number>();
        for (const scene of scenes) {
            const ids = Array.from(new Set(scene.characters.map((name) => name.trim()).filter((name) => index.has(name))));
            for (let i = 0; i < ids.length; i++) {
                for (let j = i + 1; j < ids.length; j++) {
                    const a = Math.min(index.get(ids[i])!, index.get(ids[j])!);
                    const b = Math.max(index.get(ids[i])!, index.get(ids[j])!);
                    const key = `${a}:${b}`;
                    counts.set(key, (counts.get(key) || 0) + 1);
                }
            }
        }
        return {
            nodes: named.map((character, position) => {
                const angle = (position / named.length) * Math.PI * 2 - Math.PI / 2;
                return {
                    name: character.name.trim(),
                    x: 160 + Math.cos(angle) * 112,
                    y: 108 + Math.sin(angle) * 78,
                    color: COLORS[position % COLORS.length],
                };
            }),
            edges: Array.from(counts.entries()).map(([key, count]) => {
                const [a, b] = key.split(":").map(Number);
                return { a, b, count };
            }),
        };
    }, [characters, scenes]);

    if (nodes.length < 2) return null;

    return (
        <section className="rounded-xl border border-border/70 bg-card/40 p-4" aria-label="人物关系">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">人物关系</h3>
                <span className="text-[10px] text-muted-foreground">同场次数 · 最多 8 人</span>
            </div>
            <svg viewBox="0 0 320 216" className="mx-auto mt-2 h-auto w-full max-w-[420px]" role="img" aria-label="人物同场关系">
                {edges.map((edge) => (
                    <line
                        key={`${edge.a}:${edge.b}`}
                        x1={nodes[edge.a].x}
                        y1={nodes[edge.a].y}
                        x2={nodes[edge.b].x}
                        y2={nodes[edge.b].y}
                        stroke="var(--brand)"
                        strokeOpacity={Math.min(0.75, 0.18 + edge.count * 0.12)}
                        strokeWidth={Math.min(3, 1 + edge.count * 0.4)}
                    />
                ))}
                {nodes.map((node) => (
                    <g key={node.name}>
                        <circle cx={node.x} cy={node.y} r={6} fill={node.color} style={{ filter: `drop-shadow(0 0 5px ${node.color})` }} />
                        <text x={node.x} y={node.y - 10} textAnchor="middle" fontSize="9" fill="var(--foreground)">{node.name.slice(0, 8)}</text>
                    </g>
                ))}
            </svg>
            {!edges.length ? <p className="mt-1 text-center text-[10px] text-muted-foreground">还没有同场记录，分场里勾选角色后会自动连线。</p> : null}
        </section>
    );
}

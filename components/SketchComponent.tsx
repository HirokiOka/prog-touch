import { memo, useEffect, useRef } from 'react';
import type p5Types from 'p5';

type SourceProps = {
  instancedGlobals: string;
  instancedSetup: string;
  instancedDraw: string;
  prevCode: string;
  isExecutable: boolean;
  canvasWidth: number;
  canvasHeight: number;
};

/**
 * getProblemData が生成した p5 コード文字列を、p5 のインスタンスモードで描画する。
 *
 * 【設計意図】
 * - react-p5(未メンテ)には依存せず、p5 を直接 new する自前ラッパー。
 * - 生成コードは eval ではなく `new Function` で実行する。狙いは2つ:
 *   1) 隔離スコープ … 生成コードからは「引数として明示的に渡した束縛」しか見えない。
 *      React state / props / モジュールスコープには一切触れられない（eval の危険性を排除）。
 *   2) 永続状態の共有 … setup / draw を「1つの関数スコープ内のクロージャ」として定義し、
 *      instancedGlobals（size/count/cycle/increment 等）を両者で共有・フレーム間保持する。
 * - p5 は読み込み時に window を参照するため、SSR を避けて useEffect 内で動的 import する。
 *
 * 【生成コードが素の識別子として参照する自由変数（= new Function に注入する束縛）】
 *   p5, canvasParentRef, width, height … new Function の引数として渡す
 *   TWO_PI, HALF_PI, CLOSE, keyIsPressed … 本体先頭で p5 の定数/状態から束縛する
 *   size / count / cycle / increment 等 … instancedGlobals の宣言で用意される
 */
const SketchComponent = memo<SourceProps>(function SketchComponent({
  instancedGlobals,
  instancedSetup,
  instancedDraw,
  prevCode,
  isExecutable,
  canvasWidth,
  canvasHeight,
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let instance: p5Types | null = null;
    let cancelled = false;

    // p5 本体はブラウザ専用(window 参照)のため、クライアントでのみ動的 import する
    import('p5').then(({ default: P5 }) => {
      if (cancelled || containerRef.current === null) return;

      // new Function の本体（生成コードを組み立てる）。
      // 実行可能な状態: globals を共有スコープに置き、setup/draw を定義。
      // 非実行状態(isExecutable=false): 直前の描画(prevCode)を setup として再現するのみ。
      const body = isExecutable
        ? `"use strict";
           const TWO_PI = p5.TWO_PI, HALF_PI = p5.HALF_PI, CLOSE = p5.CLOSE;
           ${instancedGlobals}
           p5.setup = function () {
             ${instancedSetup}
           };
           p5.draw = function () {
             const keyIsPressed = p5.keyIsPressed;
             ${instancedDraw}
           };`
        : `"use strict";
           const TWO_PI = p5.TWO_PI, HALF_PI = p5.HALF_PI, CLOSE = p5.CLOSE;
           p5.setup = function () {
             ${prevCode}
           };`;

      // 隔離スコープで生成コードを実行するファクトリ。
      // 渡すのは p5 / canvasParentRef / width / height のみ（それ以外は参照不可）。
      let build: (p5: p5Types, canvasParentRef: Element, width: number, height: number) => void;
      try {
        // eslint-disable-next-line no-new-func
        build = new Function('p5', 'canvasParentRef', 'width', 'height', body) as typeof build;
      } catch (e) {
        console.log(e);
        return;
      }

      const sketch = (p5: p5Types) => {
        try {
          build(p5, containerRef.current as Element, canvasWidth, canvasHeight);
        } catch (e) {
          console.log(e);
        }
      };

      instance = new P5(sketch, containerRef.current);
    });

    // アンマウント/再マウント時に p5 を破棄し、canvas の二重生成を防ぐ
    return () => {
      cancelled = true;
      if (instance !== null) instance.remove();
    };
  }, [instancedGlobals, instancedSetup, instancedDraw, prevCode, isExecutable, canvasWidth, canvasHeight]);

  return <div ref={containerRef} />;
});

export default SketchComponent;

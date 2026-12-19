import { useRef } from "preact/hooks";

/** 输入法选词的回车也可能触发隐式点击和表单提交。保留原生选词，只拦下提问动作。 */
export function useComposition() {
  const active = useRef(false);
  const reset = () => { active.current = false; };
  return {
    active,
    input: {
      // input 没有同名事件属性，Preact 会保留此处的大小写。用浏览器的原生事件名。
      oncompositionstart: () => { active.current = true; },
      oncompositionend: reset,
      onBlur: reset,
    },
  };
}

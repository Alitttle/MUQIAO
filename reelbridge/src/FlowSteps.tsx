import { Check } from "lucide-react";

const stages = ["导入视频", "校对字幕", "试听配音", "预览下载"];
export function FlowSteps({
  stage,
  available = stage,
  jump,
}: {
  stage: number;
  available?: number;
  jump?: (value: number) => void;
}) {
  return (
    <ol className="flow-steps" aria-label="制作进度">
      {stages.map((label, i) => {
        const contents = (
          <>
            <span>
              {i < available && i !== stage ? <Check size={14} /> : i + 1}
            </span>
            {label}
          </>
        );
        return (
          <li
            key={label}
            className={i < available ? "done" : ""}
            aria-current={stage === i ? "step" : undefined}
          >
            {i !== stage && jump && i > 0 && i <= available ? (
              <button onClick={() => jump(i)}>{contents}</button>
            ) : (
              <span>{contents}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

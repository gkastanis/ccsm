/**
 * Plan progress — horizontal wrapping pills.
 */
export default function PlanProgress({ plan }) {
  if (!plan?.steps?.length) return null;

  return (
    <div className="px-4 py-2 border-b border-gray-800 max-h-24 overflow-y-auto">
      <div className="flex flex-wrap gap-1.5">
        {plan.steps.map((step) => {
          const isCompleted = step.status === "completed";
          const isCurrent = step.status === "current";

          const pillColor = isCompleted
            ? "bg-green-500/20 text-green-300 border-green-500/30"
            : isCurrent
              ? "bg-blue-500/20 text-blue-300 border-blue-500/40 animate-pulse-slow"
              : "bg-gray-800/50 text-gray-500 border-gray-700/50";

          return (
            <span
              key={step.id}
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${pillColor}`}
            >
              {step.id}. {step.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

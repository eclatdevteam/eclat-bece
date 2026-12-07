import type { OverviewStatCard } from "./useSchoolOverview";

interface SchoolStatCardsProps {
  cards: OverviewStatCard[];
}

export function SchoolStatCards({ cards }: SchoolStatCardsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-4 sm:p-5 shadow-xs transition-colors flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground truncate">
                  {card.label}
                </p>
                <p className="mt-2 text-2xl sm:text-3xl font-black tracking-tight text-foreground truncate">
                  {card.value}
                </p>
              </div>
              <div
                className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${card.iconContainer}`}
              >
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2 text-[11px] font-medium text-sky-600 dark:text-[#38bdf8] truncate">
              {card.hint}
            </p>
          </div>
        );
      })}
    </div>
  );
}

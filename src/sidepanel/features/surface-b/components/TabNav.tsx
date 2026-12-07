// surface-b/components/TabNav.tsx

export type SurfaceBTab = "task" | "session" | "think" | "progress";

interface TabNavProps {
    active: SurfaceBTab;
    onChange: (tab: SurfaceBTab) => void;
    /** Unresolved Think-through questions, shown next to the Think tab. */
    thinkCount?: number;
}

const TABS: { id: SurfaceBTab; label: string }[] = [
    { id: "task", label: "Task" },
    { id: "session", label: "Session" },
    { id: "think", label: "Think" },
    { id: "progress", label: "Progress" },
];

export function TabNav({ active, onChange, thinkCount = 0 }: TabNavProps) {
    return (
        <nav className="tab-nav">
            {TABS.map((tab) => (
                <button
                    key={tab.id}
                    type="button"
                    className={`tab-nav-item ${active === tab.id ? "active" : ""}`}
                    onClick={() => onChange(tab.id)}
                >
                    {tab.label}
                    {tab.id === "think" && thinkCount > 0 && (
                        <span className="tab-count" aria-label={`${thinkCount} questions waiting`}>{thinkCount}</span>
                    )}
                </button>
            ))}
        </nav>
    );
}

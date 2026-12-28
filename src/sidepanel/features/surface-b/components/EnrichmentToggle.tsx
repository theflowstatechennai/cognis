import { useEffect, useState } from "react";
import { useSidepanelRuntime } from "../../../runtime/RuntimeContext";

/** Settings-menu switch for prompt enrichment (ADR-026). Shows what is stored, not what was clicked. */
export function EnrichmentToggle() {
    const { enrichmentSettings: settings } = useSidepanelRuntime();
    const [enabled, setEnabled] = useState<boolean | null>(null);

    useEffect(() => {
        let alive = true;
        settings.getEnabled().then(
            (value) => alive && setEnabled(value),
            (error) => console.error("[EnrichmentToggle] Could not read the setting:", error)
        );
        return () => { alive = false; };
    }, [settings]);

    const toggle = async () => {
        try {
            await settings.setEnabled(!enabled);
            setEnabled(!enabled);
        } catch (error) {
            console.error("[EnrichmentToggle] Could not save the setting:", error);
        }
    };

    return (
        <div className="settings-section">
            <div className="settings-popover-title">Prompt enrichment</div>
            <button
                className={`settings-option settings-switch ${enabled ? "active" : ""}`}
                role="switch"
                aria-checked={enabled === true}
                aria-label="Prompt enrichment"
                disabled={enabled === null}
                onClick={() => void toggle()}
            >
                <span>{enabled ? "On" : "Off"}</span>
                <span className="settings-option-badge">{enabled ? "Turn off" : "Turn on"}</span>
            </button>
            <p className="settings-note">
                {enabled
                    ? "Cognis adds instructions around your prompt when you send it. They show up in your chat. The wording is still a draft: it asks for no code and focuses on architecture."
                    : "Your prompts are sent exactly as you wrote them."}
            </p>
        </div>
    );
}

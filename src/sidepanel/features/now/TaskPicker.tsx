import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES, SKILLS, taskName } from '../../ui/tasks';
import { useThinkingRecord } from '../record/useThinkingRecord';

/** Choosing a task starts the session: there is nothing else to decide. */
export function TaskPicker({ onPick, onCancel }: { onPick: (taskId: string) => void; onCancel?: () => void }) {
  const [search, setSearch] = useState('');
  const { sessions } = useThinkingRecord();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (onCancel) field.current?.focus(); }, [onCancel]);

  const recent = useMemo(() => {
    const ids = [...(sessions ?? [])].reverse().map((s) => s.taskId).filter((id): id is string => !!id);
    return [...new Set(ids)].slice(0, 3);
  }, [sessions]);

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const skills = SKILLS
    .map((skill) => ({
      ...skill,
      tasks: skill.tasks.filter((t) => words.every((w) => `${t.display_name} ${t.category}`.toLowerCase().includes(w))),
    }))
    .filter((skill) => skill.tasks.length > 0);

  return (
    <section className="picker">
      <div className="picker-head">
        <h1>What are you working on?</h1>
        {onCancel && <button type="button" className="text-button" onClick={onCancel}>Cancel</button>}
      </div>
      <input ref={field} className="field" type="search" value={search} placeholder="Find a task" aria-label="Find a task"
        onChange={(e) => setSearch(e.target.value)} />

      {recent.length > 0 && words.length === 0 && (
        <div className="picker-group">
          <h2>Recent</h2>
          {recent.map((id) => (
            <button key={id} type="button" className="task-row" onClick={() => onPick(id)}>{taskName(id)}</button>
          ))}
        </div>
      )}

      {CATEGORIES.map((category) => {
        const inCategory = skills.filter((s) => s.category === category);
        if (inCategory.length === 0) return null;
        return (
          <div key={category} className="picker-group">
            <h2>{category}</h2>
            {inCategory.map((skill) => skill.tasks.length === 1 && !skill.tasks[0].subclass ? (
              <button key={skill.name} type="button" className="task-row" onClick={() => onPick(skill.tasks[0].task_id)}>{skill.name}</button>
            ) : (
              <div key={skill.name} className="skill" role="group" aria-label={skill.name}>
                <span>{skill.name}</span>
                <div>
                  {skill.tasks.map((t) => (
                    <button key={t.task_id} type="button" onClick={() => onPick(t.task_id)}>{t.subclass?.toLowerCase()}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      })}
      {skills.length === 0 && <p className="empty">No task matches “{search.trim()}”.</p>}
    </section>
  );
}

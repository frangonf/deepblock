import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
const steps = [
  ['Plan your day', 'Choose today or a future date. Add blocks with a start time, duration and type. Calendar and list show the same plan.'],
  ['Save a revised plan', 'Edits stay in a draft until you save. Save revised plan appends a revision and keeps your previous plan. Discard drops only unsaved edits.'],
  ['Review what changed', 'Compare two saved revisions. Past plans are read-only; your history remains available.'],
  ['Record what happened', 'Edit a block to record a focus rating or attach output. Reality runs today’s local ActivityWatch audit; Review shows findings and how much evidence is available. Activity and category data describe time at the computer; they do not measure attention or task duration.'],
  ['Capture and reflect', 'Backlog holds unscheduled tasks. Schedule today opens a prefilled block. Notes saves Markdown for the selected day.'],
];
export function HelpPage() {
  return <div className="grid max-w-3xl gap-6"><Card><CardHeader><CardTitle>Getting started</CardTitle><CardDescription>A daily plan you can revise as the day changes.</CardDescription></CardHeader><CardContent className="grid gap-5">{steps.map(([title, text]) => <section key={title}><h2 className="mb-1 font-medium">{title}</h2><p className="text-sm text-muted">{text}</p></section>)}<Link to="/planner" className="text-sm text-accent underline">Open planner</Link></CardContent></Card><Card><CardHeader><CardTitle>Focus and reflect intent</CardTitle></CardHeader><CardContent className="text-sm text-muted">The Intent switch in the header marks whether you are working on your plan (Focus) or reviewing it (Reflect). It is shared by the browser and desktop apps and does not change editing or reminders.</CardContent></Card><Card><CardHeader><CardTitle>Keyboard navigation</CardTitle></CardHeader><CardContent className="text-sm text-muted">Tab and Shift+Tab move between controls, Enter and Space activate them, and Escape closes a dialog. The date picker and the previous and next day buttons move between days. No other shortcuts are defined.</CardContent></Card></div>;
}

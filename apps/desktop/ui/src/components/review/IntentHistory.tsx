import { useQuery } from "@tanstack/react-query";
import { getIntentHistory } from "@/lib/api";
import { formatMinutes, formatPlanDate, plural } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
export function IntentHistory({ date }: { date: string }) {
  const query = useQuery({
    queryKey: ["intent-history", date],
    queryFn: () => getIntentHistory(date),
  });
  return (
    <Card data-testid="intent-history">
      <CardHeader>
        <CardTitle>Intent history</CardTitle>
        <CardDescription>
          Each time the plan or its project and goal assignments were saved on {formatPlanDate(date)}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {query.isLoading && <p>Loading intent history…</p>}
        {query.error && (
          <p role="alert">
            {query.error.message}{" "}
            <Button onClick={() => void query.refetch()}>Retry</Button>
          </p>
        )}
        {query.data?.length === 0 && (
          <p>Nothing saved for this day yet.</p>
        )}
        {query.data?.map((snapshot) => (
          <details key={snapshot.version}>
            <summary className="cursor-pointer text-sm">
              {snapshot.recorded_at} · Revision {snapshot.revision_id} · {plural(snapshot.blocks.length, "block")}
            </summary>
            <ul className="mt-2 grid gap-2 text-sm">
              {snapshot.blocks.map((block) => {
                const association = [
                  block.project && `${block.project.name} · ${block.project.ownership}`,
                  block.goal?.label,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li key={block.block_id}>
                    {block.start} · {formatMinutes(block.duration)} · {block.label} · {block.status}
                    {association && (
                      <>
                        <br />
                        {association}
                      </>
                    )}
                    {block.next_action && <p>Next action: {block.next_action}</p>}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
      </CardContent>
    </Card>
  );
}

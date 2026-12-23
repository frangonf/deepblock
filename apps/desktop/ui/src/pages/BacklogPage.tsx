import { TaskEditor } from '@/components/TaskDetails';
import { Select } from '@/components/ui/select';
import { useTranslation } from 'react-i18next';
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useSelectedDate } from '@/hooks/use-selected-date';
import { useDayPlan } from '@/hooks/use-day-plan';
import { DayNavigation } from '@/components/day-navigation';
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createBacklogTask,
  deleteBacklogTask,
  getBacklog, getContext,
  type BacklogItem,
  type BacklogStatus,
  updateBacklogTask,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { todayString } from "@/lib/utils";


function nextStatus(status: BacklogStatus): BacklogStatus {
  switch (status) {
    case "todo":
      return "inprogress";
    case "inprogress":
      return "done";
    default:
      return "todo";
  }
}

function revealTask(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: 'center' });
}

export function BacklogPage() {
  const [date, setDate] = useSelectedDate();
  const [params] = useSearchParams();
  const selected = params.get('task');
  const plan = useDayPlan(date);
  const blocks = plan.data?.revisions.at(-1)?.blocks ?? [];
  const { t } = useTranslation();
  const [project, filter] = useState('');
  const projects = useQuery({queryKey: ['context'],queryFn: getContext}).data?.projects ?? [];
  const columns: Array<{ status: BacklogStatus | 'planned' | 'waiting'; title: string }> = [
    { status: "todo", title: t('backlog.toDo') },
    { status: 'planned', title: t('board.planned') },
    { status: 'waiting', title: t('board.waiting') },
    { status: "inprogress", title: t('backlog.inProgress') },
    { status: "done", title: t('planner.done') },
  ];
  const [newTask, setNewTask] = useState("");
  const queryClient = useQueryClient();
  const backlogQuery = useQuery({ queryKey: ["backlog"], queryFn: getBacklog });
  const refresh = async () =>
    queryClient.invalidateQueries({ queryKey: ["backlog"] });

  const createMutation = useMutation({
    mutationFn: createBacklogTask,
    onSuccess: async (_, submitted) => {
      setNewTask((current) => current.trim() === submitted ? "" : current);
      toast.success(t('backlog.backlogTaskAdded'));
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const updateMutation = useMutation({
    mutationFn: ({
      taskId,
      status,
    }: {
      taskId: string;
      status: BacklogStatus;
    }) => updateBacklogTask(taskId, status),
    onSuccess: async () => {
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const deleteMutation = useMutation({
    mutationFn: deleteBacklogTask,
    onSuccess: async () => {
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const tasks = backlogQuery.data ?? [];
  const backlog = tasks.filter(task => !project || task.details?.project_id === project)
    .sort((a,b) => (b.details?.priority ?? 0) - (a.details?.priority ?? 0));
  const lane = (item:BacklogItem) => {
    if (item.status === 'done') return item.status;
    if (item.details?.waiting || tasks.some(dep => dep.id === item.details?.after && dep.status !== 'done')) return 'waiting';
    if (item.status === 'todo' && blocks.some(block => block.status !== 'cancelled' && block.metadata.backlog_task_id === item.id)) return 'planned';
    return item.status;
  };

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('backlog.backlogBoard')}</CardTitle>
          <CardDescription>
            {t('backlog.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-3 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newTask.trim() || createMutation.isPending) return;
              createMutation.mutate(newTask.trim());
            }}
          >
            <Input
              aria-label={t('backlog.newTask')}
              className="min-w-0 flex-1"
              key={params.get('capture')}
              autoFocus={params.has('capture')}
              data-testid="backlog-input"
              value={newTask}
              onChange={(event) => setNewTask(event.target.value)}
              placeholder={t('backlog.placeholder')}
            />
            <Button type="submit" className="shrink-0 whitespace-nowrap" disabled={!newTask.trim() || createMutation.isPending}>
              <Plus className="h-4 w-4" />
              {t('backlog.addTask')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {projects.length > 0 && <Select aria-label={t('planner.project')} value={project} onChange={e => filter(e.target.value)}>
        <option value="">{t('board.all')}</option>
        {projects.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </Select>}
      <DayNavigation date={date} onChange={setDate} />
      {plan.error && <p role="alert">{t('compare.couldNotLoadThisDay')}</p>}
      {selected && backlogQuery.data && !backlog.some(item => item.id === selected) && (
        <p role="status">{t('backlog.taskUnavailable')}</p>
      )}
      {backlogQuery.isLoading ? <p role="status" className="text-sm text-muted">{t('backlog.loadingTasks')}</p> : backlogQuery.error ? <p role="alert" className="text-sm text-danger">{t('backlog.couldNotLoadTasks')} {backlogQuery.error.message}</p> : backlog.length === 0 ? <Card><CardHeader><CardTitle>{t('backlog.yourBacklogIsClear')}</CardTitle><CardDescription>{t('backlog.emptyHint')}</CardDescription></CardHeader></Card> : (
      <div className="grid gap-4 md:grid-cols-3">
        {columns.filter(column => column.status !== 'waiting' && column.status !== 'planned' || backlog.some(item => lane(item) === column.status)).map((column) => (
          <Card key={column.status}>
            <CardHeader>
              <CardTitle>{column.title}</CardTitle>
              <CardDescription>
                {t('counts.task', { count: backlog.filter((item) => lane(item) === column.status).length })}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {backlog
                .filter((item) => lane(item) === column.status)
                .map((item: BacklogItem) => {
                  const linked = blocks.filter(block => block.status !== 'cancelled' && block.metadata.backlog_task_id === item.id);
                  const canComplete = item.status === 'todo' && linked.some(block => block.status === 'done');
                  return (
                    <div
                      key={item.id}
                      ref={selected === item.id ? revealTask : undefined}
                      data-linked={selected === item.id}
                      className="rounded-[var(--db-radius)] border border-line bg-raised p-4 data-[linked=true]:border-accent"
                      data-testid={`backlog-${item.id}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-ink break-all">{item.label}</div>
                          {linked.map(block => (
                            <Link key={block.id} className="block text-sm text-accent underline" to={`/planner?date=${date}&block=${encodeURIComponent(block.id)}`}>
                              {t('backlog.scheduled', { time: block.start, label: block.label })}
                            </Link>
                          ))}
                        </div>
                        <div className="flex flex-wrap justify-end gap-2">
                          {item.status !== "done" && date >= todayString() ? (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                to={`/planner?date=${date}&scheduleTask=${encodeURIComponent(item.id)}`}
                              >
                                <CalendarPlus className="h-3.5 w-3.5" />
                                {date === todayString() ? t('backlog.scheduleToday') : t('backlog.scheduleDay')}
                              </Link>
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              updateMutation.mutate({
                                taskId: item.id,
                                status: canComplete ? "done" : nextStatus(item.status),
                              })
                            }
                          >
                            {canComplete ? t("backlog.completeLinked") : item.status === "done"
                              ? t('planner.reopen')
                              : item.status === "todo"
                                ? t('backlog.startTask')
                                : t('backlog.completeTask')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteMutation.mutate(item.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t('planner.delete')}
                          </Button>
                        </div>
                      </div>
                      <TaskEditor item={item} tasks={tasks} projects={projects} date={date} />
                    </div>
                  );
                })}
              {backlog.filter((item) => lane(item) === column.status)
                .length === 0 ? (
                <div className="rounded-[var(--db-radius)] border border-dashed border-line p-4 text-sm text-muted">
                  {t('backlog.noTasksHereYet')}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
      )}
    </div>
  );
}

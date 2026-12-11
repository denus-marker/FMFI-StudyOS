export type Subject = {
  id: string;
  name: string;
  semester: string | null;
  color: string | null;
  description: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  task_count: number;
  pending_tasks: number;
};
export type Priority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type Task = {
  id: string;
  title: string;
  subject_id: string | null;
  subject_name: string | null;
  subject_color: string | null;
  description: string | null;
  due_at: string | null;
  estimate_minutes: number | null;
  priority: Priority;
  status: TaskStatus;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};
export type Overview = {
  as_of: string;
  subjects_count: number;
  active_tasks_count: number;
  deadlines_count: number;
  today_count: number;
  overdue_count: number;
  completed_tasks_count: number;
  today_plan: Task[];
  upcoming_deadlines: Task[];
  subjects: Subject[];
  recent_activity: (
    | { kind: 'subject'; updated_at: string; subject: Subject }
    | { kind: 'task'; updated_at: string; task: Task }
  )[];
};

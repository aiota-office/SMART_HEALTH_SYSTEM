import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ListChecks, Plus, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Empty, Input, Loading, Modal, PageHeader } from "../components/ui";
import { api, post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { toast } from "../stores/toast";

interface QuizRow { id: number; title: string; experiment_code: string; questions: number; best_score: number | null }
interface QuizDetail { id: number; title: string; questions: { text: string; options: string[] }[] }
interface Result { score: number; total: number; xp_gained: number; results: { correct: boolean; correct_index: number; explanation: string }[] }

function Take({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const quiz = useQuery({ queryKey: ["quiz", id], queryFn: () => api<QuizDetail>(`/quizzes/${id}`) });
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const submit = useMutation({
    mutationFn: () => post<Result>(`/quizzes/${id}/attempt`, { answers: quiz.data!.questions.map((_, i) => answers[i]) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["quizzes"] }); void qc.invalidateQueries({ queryKey: ["progress"] }); },
  });
  const r = submit.data;
  if (!quiz.data) return <Loading />;
  return (
    <div className="space-y-4">
      {quiz.data.questions.map((q, i) => (
        <fieldset key={i} className="rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-medium">{i + 1}. {q.text}</legend>
          <div className="mt-2 grid gap-2">
            {q.options.map((o, j) => {
              const chosen = answers[i] === j;
              const verdict = r ? (j === r.results[i].correct_index ? "border-emerald bg-emerald/10" : chosen ? "border-danger bg-danger/10" : "border-line") : chosen ? "border-accent bg-accent/10" : "border-line";
              return (
                <button key={j} disabled={!!r} onClick={() => setAnswers({ ...answers, [i]: j })} className={`min-h-11 rounded-xl border px-3 py-2 text-left text-sm ${verdict}`}>{o}</button>
              );
            })}
          </div>
          {r && <p className="mt-2 flex items-center gap-1 text-sm">{r.results[i].correct ? <CheckCircle2 className="size-4 text-emerald" /> : <XCircle className="size-4 text-danger" />} {r.results[i].explanation}</p>}
        </fieldset>
      ))}
      {r ? (
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">Score {r.score} / {r.total}{r.xp_gained ? ` · +${r.xp_gained} XP` : r.score / r.total < 0.6 ? " · 60 % needed for XP" : ""}</p>
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <Button variant="primary" disabled={!can(user, "learn") || Object.keys(answers).length < quiz.data.questions.length} loading={submit.isPending} onClick={() => submit.mutate()}>
          {can(user, "learn") ? "Submit answers" : "Your role cannot submit quizzes"}
        </Button>
      )}
    </div>
  );
}

function Create({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState([{ text: "", options: ["", ""], correct_index: 0, explanation: "" }]);
  const update = (i: number, patch: Partial<(typeof questions)[0]>) => setQuestions(questions.map((q, j) => (i === j ? { ...q, ...patch } : q)));
  const save = useMutation({ mutationFn: () => post("/quizzes", { title, questions }), onSuccess: () => { toast("Quiz created", "success"); void qc.invalidateQueries({ queryKey: ["quizzes"] }); onDone(); } });
  return (
    <div className="space-y-3">
      <Input placeholder="Quiz title" value={title} onChange={(e) => setTitle(e.target.value)} />
      {questions.map((q, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-line p-3">
          <Input placeholder={`Question ${i + 1}`} value={q.text} onChange={(e) => update(i, { text: e.target.value })} />
          {q.options.map((o, j) => (
            <div key={j} className="flex items-center gap-2">
              <input type="radio" name={`correct-${i}`} checked={q.correct_index === j} onChange={() => update(i, { correct_index: j })} aria-label="Correct option" className="size-5" />
              <Input placeholder={`Option ${j + 1}`} value={o} onChange={(e) => update(i, { options: q.options.map((x, k) => (k === j ? e.target.value : x)) })} />
            </div>
          ))}
          <div className="flex gap-2">
            <Button size="sm" disabled={q.options.length >= 6} onClick={() => update(i, { options: [...q.options, ""] })}>Add option</Button>
            <Button size="sm" variant="ghost" icon={Trash2} disabled={questions.length < 2} onClick={() => setQuestions(questions.filter((_, k) => k !== i))}>Remove question</Button>
          </div>
          <Input placeholder="Explanation shown after answering" value={q.explanation} onChange={(e) => update(i, { explanation: e.target.value })} />
        </div>
      ))}
      <div className="flex gap-2">
        <Button icon={Plus} onClick={() => setQuestions([...questions, { text: "", options: ["", ""], correct_index: 0, explanation: "" }])}>Add question</Button>
        <Button variant="primary" loading={save.isPending} disabled={title.length < 3 || questions.some((q) => q.text.length < 3 || q.options.some((o) => !o.trim()))} onClick={() => save.mutate()}>Save quiz</Button>
      </div>
    </div>
  );
}

export default function Quizzes() {
  const user = useAuth((s) => s.user);
  const quizzes = useQuery({ queryKey: ["quizzes"], queryFn: () => api<QuizRow[]>("/quizzes") });
  const [taking, setTaking] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Assessments and Quizzes" subtitle="Answers are checked on the server. Scoring 60 % or more awards XP once per quiz." icon={ListChecks}
        actions={can(user, "content.manage") && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Create quiz</Button>} />
      {quizzes.isLoading ? <Loading /> : quizzes.data?.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {quizzes.data.map((q) => (
            <Card key={q.id} title={q.title} className="flex flex-col">
              <p className="mb-3 text-sm text-mute">{q.questions} questions {q.experiment_code && `· ${q.experiment_code.toUpperCase()}`}</p>
              <div className="mt-auto flex items-center justify-between">
                {q.best_score !== null ? <Badge tone="accent">Best {q.best_score}/{q.questions}</Badge> : <Badge>Not attempted</Badge>}
                <Button variant="primary" size="sm" onClick={() => setTaking(q.id)}>Start</Button>
              </div>
            </Card>
          ))}
        </div>
      ) : <Empty icon={ListChecks} title="No quizzes" />}
      <Modal open={taking !== null} onClose={() => setTaking(null)} title={quizzes.data?.find((q) => q.id === taking)?.title ?? "Quiz"} wide>
        {taking !== null && <Take id={taking} onClose={() => setTaking(null)} />}
      </Modal>
      <Modal open={creating} onClose={() => setCreating(false)} title="Create quiz" wide>
        <Create onDone={() => setCreating(false)} />
      </Modal>
    </>
  );
}

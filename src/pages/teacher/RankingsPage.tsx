import React, { useEffect, useState } from 'react';
import { Trophy, Medal, History, Award } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { AlertBanner, Badge, Card, EmptyState, LoadingState, inputClass } from '../../components/UI';

export const RankingsPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [batchId, setBatchId] = useState('');
  const [testId, setTestId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadRankings = async (bId?: string, tId?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (bId) qs.set('batchId', bId);
      if (tId) qs.set('testId', tId);
      const res = await apiFetch(`/api/teacher/rankings?${qs.toString()}`);
      setData(res);
      if (!bId && res.selectedBatchId) setBatchId(String(res.selectedBatchId));
      if (!tId && res.selectedTestId) setTestId(String(res.selectedTestId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rankings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRankings();
  }, []);

  const handleBatchChange = (nextBatchId: string) => {
    setBatchId(nextBatchId);
    setTestId('');
    loadRankings(nextBatchId, '');
  };

  const handleTestChange = (nextTestId: string) => {
    setTestId(nextTestId);
    loadRankings(batchId, nextTestId);
  };

  if (loading && !data) return <LoadingState message="Calculating batch leaderboards..." />;
  if (error) return <AlertBanner type="error" message={error} />;

  const leaderboard = data?.leaderboard || [];
  const examSnapshot = data?.examSnapshot || [];
  const history = data?.history || [];

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
            Student Ranking & Leaderboard
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Automated batch rankings using standard competition ranking (1, 1, 3) with fair tie handling and full exam history.
          </p>
        </div>

        <select
          value={batchId}
          onChange={(e) => handleBatchChange(e.target.value)}
          className={`${inputClass} sm:w-64`}
        >
          {(data?.batches || []).map((b: any) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.batch_code})
            </option>
          ))}
        </select>
      </div>

      {/* Top 3 Podium */}
      {leaderboard.length > 0 && (
        <div className="grid sm:grid-cols-3 gap-4">
          {leaderboard.slice(0, 3).map((top: any, i: number) => {
            const colors = [
              'from-amber-400 to-orange-500',
              'from-slate-400 to-slate-600',
              'from-amber-600 to-yellow-700',
            ];
            return (
              <Card key={top.studentId} className="p-5 relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <div className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${colors[i] || colors[2]} text-white flex items-center justify-center font-display font-extrabold text-lg shadow-md`}>
                    #{top.rankPosition}
                  </div>
                  {top.isTied && <Badge variant="purple">Tied Score</Badge>}
                </div>
                <h3 className="mt-3 text-lg font-display font-bold text-slate-900 dark:text-white">{top.studentName}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{top.studentCode}</p>
                <div className="mt-3 flex items-baseline justify-between pt-3 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-2xl font-display font-extrabold text-indigo-600 dark:text-indigo-400">
                    {top.percentage}%
                  </span>
                  <span className="text-xs text-slate-500">
                    {top.totalMarksObtained}/{top.totalMaxMarks} ({top.testsTaken} tests)
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Cumulative Leaderboard */}
        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-500 shrink-0" /> Cumulative Batch Leaderboard
            </h3>
            <Badge variant="blue">Tie-Safe Ranking</Badge>
          </div>
          {leaderboard.length === 0 ? (
            <EmptyState
              icon={<Award className="w-6 h-6" />}
              title="No Graded Exams Yet"
              description="Enter student marks in Tests & Examinations to generate batch rankings."
            />
          ) : (
            <>
              <div className="sm:hidden space-y-2.5">
                {leaderboard.map((row: any) => (
                  <div key={row.studentId} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">
                        <span className="text-indigo-600 dark:text-indigo-400 mr-1.5">#{row.rankPosition}</span>
                        {row.studentName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {row.studentCode} • {row.totalMarksObtained}/{row.totalMaxMarks} {row.isTied ? '• Tied' : ''}
                      </div>
                    </div>
                    <Badge variant={row.percentage >= 85 ? 'green' : row.percentage >= 65 ? 'blue' : 'amber'} className="shrink-0">
                      {row.percentage}%
                    </Badge>
                  </div>
                ))}
              </div>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Rank</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Total Score</th>
                      <th className="py-2.5 px-3">Percentage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {leaderboard.map((row: any) => (
                      <tr key={row.studentId}>
                        <td className="py-3 px-3 font-display font-extrabold text-indigo-600 dark:text-indigo-400">
                          #{row.rankPosition} {row.isTied && <span className="text-[10px] font-semibold text-purple-500">(Tied)</span>}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold">{row.studentName}</div>
                          <div className="text-xs text-slate-500">{row.studentCode}</div>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium">
                          {row.totalMarksObtained} / {row.totalMaxMarks}
                        </td>
                        <td className="py-3 px-3">
                          <Badge variant={row.percentage >= 85 ? 'green' : row.percentage >= 65 ? 'blue' : 'amber'}>
                            {row.percentage}%
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        {/* Per-Examination Snapshot */}
        <Card className="p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Medal className="w-5 h-5 text-indigo-500 shrink-0" /> Examination Ranking Snapshot
            </h3>
            <select
              value={testId}
              onChange={(e) => handleTestChange(e.target.value)}
              className={`${inputClass} sm:w-56 py-1.5 text-xs`}
            >
              {(data?.batchTests || []).map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.test_date})
                </option>
              ))}
            </select>
          </div>

          {examSnapshot.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No ranking snapshot recorded for the selected test.</p>
          ) : (
            <>
              <div className="sm:hidden space-y-2.5">
                {examSnapshot.map((row: any) => (
                  <div key={row.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">
                        <span className="text-purple-600 dark:text-purple-400 mr-1.5">#{row.rank_position}</span>
                        {row.student_name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {row.marks_obtained} / {row.max_marks} {row.is_tied === 1 ? '• Tied' : ''}
                      </div>
                    </div>
                    <Badge variant="purple" className="shrink-0">{row.percentage}%</Badge>
                  </div>
                ))}
              </div>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Rank</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Marks</th>
                      <th className="py-2.5 px-3">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {examSnapshot.map((row: any) => (
                      <tr key={row.id}>
                        <td className="py-3 px-3 font-bold text-purple-600 dark:text-purple-400">
                          #{row.rank_position} {row.is_tied === 1 && <span className="text-[10px]">(Tied)</span>}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold">{row.student_name}</div>
                          <div className="text-xs text-slate-500">{row.student_code}</div>
                        </td>
                        <td className="py-3 px-3">{row.marks_obtained} / {row.max_marks}</td>
                        <td className="py-3 px-3 font-bold">{row.percentage}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Previous Ranking History */}
      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
          <History className="w-5 h-5 text-emerald-500" /> Previous Examination Ranking History
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No historical exam rankings yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 px-3">Exam Date</th>
                  <th className="py-2.5 px-3">Test</th>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Rank</th>
                  <th className="py-2.5 px-3">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {history.map((h: any, idx: number) => (
                  <tr key={`${h.test_id}-${h.student_id}-${idx}`}>
                    <td className="py-2.5 px-3">{h.test_date}</td>
                    <td className="py-2.5 px-3 font-medium">{h.test_name} ({h.subject})</td>
                    <td className="py-2.5 px-3 font-semibold">{h.student_name}</td>
                    <td className="py-2.5 px-3 font-bold text-indigo-600 dark:text-indigo-400">
                      #{h.rank_position}{h.is_tied === 1 ? ' (Tied)' : ''}
                    </td>
                    <td className="py-2.5 px-3">{h.marks_obtained}/{h.max_marks} ({h.percentage}%)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

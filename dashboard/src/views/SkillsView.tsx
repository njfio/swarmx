import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export function SkillsView() {
  const { data: skills } = useQuery({
    queryKey: ['skills'],
    queryFn: api.listSkills,
  });

  return (
    <div className="p-4 space-y-4">
      <h2 className="text-lg font-semibold text-zinc-100">Skills</h2>
      {skills?.length === 0 && (
        <p className="text-sm text-zinc-500">No skills registered</p>
      )}
      <div className="space-y-2">
        {skills?.map((skill) => (
          <div key={skill.id} className="p-3 bg-zinc-800 rounded border border-zinc-700">
            <div className="flex justify-between items-start">
              <div>
                <div className="font-semibold text-zinc-200">{skill.name}</div>
                <div className="text-xs text-zinc-400 mt-1">{skill.description}</div>
              </div>
              <div className="text-right text-xs text-zinc-500">
                <div>v{skill.version}</div>
                <div>{skill.invocation_count} invocations</div>
              </div>
            </div>
            <div className="text-xs text-zinc-500 mt-2">Owner: @{skill.owner}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

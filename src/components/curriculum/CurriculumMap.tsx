import type { CSSProperties } from 'react';
import { MapArt } from '@/components/world/map/MapArt';
import { stageAnchor, type CurriculumWorld } from '@/lib/curriculum/curriculum';
import { getWorld, mapRoute, nodePercent } from '@/lib/world/worlds';

/**
 * 월드맵과 같은 지도의 정지 그림 (P14-05): 가로 지도 한 장, 앰비언트·패럴랙스 없음. 길은 아직 걷지 않은 연필 점선.
 * `linked`면 스테이지 이름표가 아래 차례로 가는 링크(지도 폭 600px부터 번호, 900px부터 이름까지 보임 — 낭독 이름은 늘 이름까지. 그 아래는 그림만 — 같은 링크가 바로 아래 차례에 있음)
 */
export function CurriculumMap({
  world,
  linked = false,
}: {
  world: CurriculumWorld;
  linked?: boolean;
}) {
  const info = getWorld(world.slug);
  if (!info?.map) return null;
  const { path, layouts } = info.map;
  const layout = layouts.wide;
  const { all, todo } = mapRoute(layout.nodes, path, 0);
  return (
    <div className="wm cu-mapbox">
      <div
        className="cu-map"
        style={{ aspectRatio: `${layout.width} / ${layout.height}` }}
      >
        <div aria-hidden>
          <MapArt
            name="wide"
            layout={layout}
            theme={info.theme}
            landmarks={world.stages.map((s) => ({
              theme: s.theme,
              locked: false,
              boss: s.isFinal,
            }))}
            route={{ all, todo }}
            curve={path}
          />
        </div>
        {linked && (
          <ol className="cu-nodes" role="list">
            {world.stages.map((s, i) => (
              <li
                key={s.order}
                style={nodePercent(layout, layout.nodes[i]) as CSSProperties}
              >
                <a href={`#${stageAnchor(s.order)}`} className="cu-node">
                  <span className="cu-no font-sans">{s.order}</span>
                  <span className="cu-node-t">{s.title}</span>
                </a>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

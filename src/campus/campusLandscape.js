import raw from '../../_ref/landscape-v2.json' with { type: 'json' };
import { prepareRoads } from './RoadPrep.js';

// 全工程共用的一份景观数据：道路中心线已做拉直、转角圆弧化与断头端点吸附（见 RoadPrep.js）。
// 路面、路缘、绿化避让、步道、斑马线、寻路、小地图都读这一份，保证几何互相对得上。
export default { ...raw, roads: prepareRoads(raw.roads) };
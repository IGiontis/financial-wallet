import * as echarts from "echarts/core";
import { SankeyChart, SunburstChart } from "echarts/charts";
import { TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";

// Only the chart types drawn are registered: the `echarts` barrel would pull the whole library into the bundle.
// SVG rather than canvas, as the rest of the page (recharts): crisp on high-DPI screens, and it prints.
echarts.use([SankeyChart, SunburstChart, TooltipComponent, SVGRenderer]);

export default echarts;

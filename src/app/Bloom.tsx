import { useRenderPipeline } from "@react-three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { emissive, mrt, output } from "three/tsl";

const STRENGTH = 1.2;
const RADIUS = 0.4;
/** Emissive brightness below this doesn't glow. */
const THRESHOLD = 0.2;

/**
 * Makes emissive materials glow. Only the emissive output feeds the bloom, so lit surfaces stay
 * crisp however bright they get.
 */
export function Bloom() {
  useRenderPipeline(
    ({ renderPipeline, passes }) => {
      const sceneColor = passes.scenePass.getTextureNode("output");
      const glow = bloom(passes.scenePass.getTextureNode("emissive"), STRENGTH, RADIUS, THRESHOLD);
      renderPipeline.outputNode = sceneColor.add(glow);
    },
    ({ passes }) => {
      passes.scenePass.setMRT(mrt({ output, emissive }));
    },
  );

  return null;
}

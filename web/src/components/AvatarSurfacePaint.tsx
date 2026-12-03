import type { AvatarMaterial } from '../../../shared/types';

// All paths are in body-bounding-box coordinates (0..100). The same lighting
// follows the outline of a tiny ear, a community silhouette or the main body.
const reflections = {
  chrome: (
    <>
      <path d="M0 36Q39 54 100 22V41Q46 69 0 49Z" fill="#fbfdff" opacity=".88" />
      <path d="M0 49Q50 69 100 41V50Q52 76 0 57Z" fill="#0c1528" opacity=".72" />
      <path d="M10 78Q51 98 96 66Q63 108 10 85Z" fill="#c7eafa" opacity=".7" />
    </>
  ),
  crystal: (
    <>
      <path d="M0 0H68L35 23L8 58Z" fill="white" opacity=".47" />
      <path d="M68 0L90 26L35 23Z" fill="#d8f8ff" opacity=".67" />
      <path d="M0 100L8 58L35 23L31 72Z" fill="#172c55" opacity=".31" />
      <path d="M31 72L90 26L70 81Z" fill="#c8f6ff" opacity=".29" />
      <path d="M90 26L100 0V100L70 81Z" fill="#0c193a" opacity=".36" />
      <path d="M0 100L31 72L70 81L100 100Z" fill="#e8fdff" opacity=".46" />
    </>
  ),
  enamel: (
    <>
      <path
        d="M8 27Q20 3 50 5Q65 5 59 12Q56 16 43 15Q22 14 13 29Q7 36 8 27Z"
        fill="#fff"
        opacity=".87"
      />
      <path d="M73 86Q87 80 93 64Q92 82 80 90Q68 96 73 86Z" fill="#ffe6ce" opacity=".54" />
    </>
  ),
  obsidian: (
    <>
      <path d="M0 0H100L70 13L28 19L0 52Z" fill="#d4ceef" opacity=".53" />
      <path d="M0 45L28 19L13 61L0 80Z" fill="#b7cade" opacity=".28" />
      <path d="M100 27L88 82L41 100L73 77Z" fill="#a396cf" opacity=".32" />
      <path d="M89 80L100 45V100H46Z" fill="#040913" opacity=".79" />
    </>
  ),
  satin: (
    <>
      <path
        d="M-8 78Q24 64 40 41Q58 15 104 12Q64 27 47 50Q30 72 -8 88Z"
        fill="#fff8df"
        opacity=".33"
      />
      <path
        d="M-6 84Q28 69 44 46Q65 18 105 14"
        fill="none"
        stroke="#fff6e7"
        strokeWidth="1.3"
        opacity=".57"
      />
      <path
        d="M-4 92Q32 78 53 54Q70 35 105 24"
        fill="none"
        stroke="#362037"
        strokeWidth="2"
        opacity=".20"
      />
    </>
  ),
  holographic: (
    <>
      <path d="M-6 50Q21 12 62 7T104 -7V4Q59 10 36 26Q17 39 -6 68Z" fill="#9affef" opacity=".61" />
      <path
        d="M6 106Q25 63 72 48Q91 42 105 24Q95 46 74 57Q42 72 26 106Z"
        fill="#ffbdf8"
        opacity=".6"
      />
      <path d="M63 102Q74 84 106 61V76Q87 86 80 102Z" fill="#cbffbb" opacity=".69" />
    </>
  ),
};

type SurfaceMaterial = keyof typeof reflections;

export function AvatarSurfacePaint({ id, material }: { id: string; material: SurfaceMaterial }) {
  return (
    <pattern id={id} width="1" height="1" viewBox="0 0 100 100" preserveAspectRatio="none">
      <rect width="100" height="100" fill={`url(#${id}-volume)`} />
      {reflections[material]}
    </pattern>
  );
}

export function isSurfaceMaterial(material: AvatarMaterial): material is SurfaceMaterial {
  return Object.hasOwn(reflections, material);
}

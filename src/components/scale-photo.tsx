import { PrivatePhoto } from './private-photo';

/** The laundry's photo of its scale. */
export const ScalePhoto = ({ path, height }: { path: string; height?: number }) =>
  <PrivatePhoto bucket="scale-photos" path={path} label="Photo of the laundry's scale" height={height} />;

import { bands } from './model';
export const monthlyRentMultiplier = 100n;
export const commercialBands = [
  ...bands('commercial', '2019-04-02', '', [
    [6500, 2200, 90000],
    [5500, 1900, 69000],
    [3800, 1300, 54000],
    [3000, 1000, 54000],
    [3000, 1000, 37000],
  ]),
];

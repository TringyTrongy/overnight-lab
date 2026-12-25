// One ordinary train for each number of pushers you can meet: the one whose times came closest to the average of many.
export const TRAINS = { 0: 16, 1: 15, 4: 5, 8: 14, 16: 12, 20: 16, 32: 11, 33: 14 };
// Each person who pushed in gets copied by three more. If nobody did, someone gives it a go.
export const spread = (pushed) => (pushed === 0 ? 1 : pushed * 4 >= 32 ? (pushed * 4 === 32 ? 32 : 33) : pushed * 4);

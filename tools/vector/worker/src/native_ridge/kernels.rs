// SciPy 1.17.0 _gaussian_kernel1d(1,order,4)[::-1], BSD-3-Clause.
// Copyright SciPy developers; source/SCIPY-LICENSE.txt. Fixed binary64 correlation weights.
pub const WEIGHTS: [[f64; 9]; 3] = [
    [
        f64::from_bits(0x3f218a9c4fd536c6),
        f64::from_bits(0x3f722724cb7eb269),
        f64::from_bits(0x3faba4b99d1799ab),
        f64::from_bits(0x3fcef8eb9ad499ba),
        f64::from_bits(0x3fd9884a307594fb),
        f64::from_bits(0x3fcef8eb9ad499ba),
        f64::from_bits(0x3faba4b99d1799ab),
        f64::from_bits(0x3f722724cb7eb269),
        f64::from_bits(0x3f218a9c4fd536c6),
    ],
    [
        f64::from_bits(0xbf418a9c4fd536c6),
        f64::from_bits(0xbf8b3ab7313e0b9e),
        f64::from_bits(0xbfbba4b99d1799ab),
        f64::from_bits(0xbfcef8eb9ad499ba),
        f64::from_bits(0x0000000000000000),
        f64::from_bits(0x3fcef8eb9ad499ba),
        f64::from_bits(0x3fbba4b99d1799ab),
        f64::from_bits(0x3f8b3ab7313e0b9e),
        f64::from_bits(0x3f418a9c4fd536c6),
    ],
    [
        f64::from_bits(0x3f6071f28ad7e35a),
        f64::from_bits(0x3fa22724cb7eb269),
        f64::from_bits(0x3fc4bb8b35d1b340),
        f64::from_bits(0x0000000000000000),
        f64::from_bits(0xbfd9884a307594fb),
        f64::from_bits(0x0000000000000000),
        f64::from_bits(0x3fc4bb8b35d1b340),
        f64::from_bits(0x3fa22724cb7eb269),
        f64::from_bits(0x3f6071f28ad7e35a),
    ],
];

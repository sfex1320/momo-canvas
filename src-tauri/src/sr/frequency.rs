#[derive(Clone, Copy, Default)]
pub(crate) struct Complex {
    pub(crate) re: f64,
    pub(crate) im: f64,
}
pub(crate) fn fft(values: &mut [Complex]) {
    let n = values.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            values.swap(i, j);
        }
    }
    let mut length = 2;
    while length <= n {
        let angle = -2.0 * std::f64::consts::PI / length as f64;
        let (sine, cosine) = angle.sin_cos();
        for base in (0..n).step_by(length) {
            let (mut wr, mut wi) = (1.0, 0.0);
            for k in 0..length / 2 {
                let a = values[base + k];
                let b = values[base + k + length / 2];
                let v = Complex {
                    re: wr * b.re - wi * b.im,
                    im: wr * b.im + wi * b.re,
                };
                values[base + k] = Complex {
                    re: a.re + v.re,
                    im: a.im + v.im,
                };
                values[base + k + length / 2] = Complex {
                    re: a.re - v.re,
                    im: a.im - v.im,
                };
                (wr, wi) = (wr * cosine - wi * sine, wr * sine + wi * cosine);
            }
        }
        length *= 2;
    }
}

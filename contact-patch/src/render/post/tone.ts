/** The game's film curve, shared by the post pass and by materials that draw straight to the screen (potato preset and VR). */
export const TONE_GLSL = /* glsl */`
// A straight middle with a soft toe and shoulder, applied half per channel and half by brightness: strong light washes out, colours keep their hue
vec3 cpCurve( vec3 x ) { const float P = 1.0, a = 1.0, m = 0.22, l = 0.4, c = 1.33; float l0 = ( P - m ) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = ( a * P ) / ( P - S1 );
  vec3 w0 = 1.0 - smoothstep( vec3( 0.0 ), vec3( m ), x ), w2 = step( vec3( m + l0 ), x ), w1 = 1.0 - w0 - w2; vec3 T = m * pow( x / m, vec3( c ) ), S = P - ( P - S1 ) * exp( - C2 * ( x - S0 ) / P ), L = m + a * ( x - m ); return T * w0 + L * w1 + S * w2; }
vec3 cpTone( vec3 c, float night ) {
  c = max( c, vec3( 0.0 ) ); float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( c, l * vec3( 0.86, 0.98, 1.22 ), night * 0.38 * ( 1.0 - smoothstep( 0.0, 0.32, l ) ) ); // the eye loses colour in the dark
  float k = max( max( c.r, c.g ), max( c.b, 1e-5 ) ); vec3 a = cpCurve( c ), b = c * ( cpCurve( vec3( k ) ).x / k ); vec3 o = mix( a, b, 0.35 ); float y = dot( o, vec3( 0.2126, 0.7152, 0.0722 ) ); return clamp( mix( vec3( y ), o, 1.07 ), 0.0, 1.0 ); }
vec3 cpEncode( vec3 c ) { return mix( 12.92 * c, 1.055 * pow( max( c, vec3( 1e-6 ) ), vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }
`;

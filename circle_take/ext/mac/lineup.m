
//





#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>

#ifndef SRC_ID
#define SRC_ID "dev"
#endif

#pragma mark 小工具

typedef struct { double x, y; } P2;                       
static inline double hyp(P2 a, P2 b) { return hypot(a.x - b.x, a.y - b.y); }
static inline double lim(double v, double a, double b) { return v < a ? a : v > b ? b : v; }
static inline double ramp(double v, double a, double b) { return lim((v - a) / (b - a), 0, 1); }
static NSNumber *R(double v, int n) { double k = pow(10, n); return @(round((isfinite(v) ? v : 0) * k) / k); }
static NSString *b64(const float *v, int n) { return [[NSData dataWithBytes:v length:n * 4] base64EncodedStringWithOptions:0]; }

static void say(NSDictionary *d) {
    NSMutableData *s = [[NSJSONSerialization dataWithJSONObject:d options:0 error:nil] mutableCopy];
    [s appendBytes:"\n" length:1];
    @synchronized([NSFileHandle class]) { fwrite(s.bytes, 1, s.length, stdout); fflush(stdout); }
}

static CGColorSpaceRef srgb(void) { static CGColorSpaceRef c; static dispatch_once_t o; dispatch_once(&o, ^{ c = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); }); return c; }

static void save(CGImageRef g, NSString *path, BOOL png, double q) {
    if (!g) return;
    CGImageDestinationRef d = CGImageDestinationCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], png ? CFSTR("public.png") : CFSTR("public.jpeg"), 1, NULL);
    if (!d) return;
    CGImageDestinationAddImage(d, g, (__bridge CFDictionaryRef)(png ? @{} : @{(id)kCGImageDestinationLossyCompressionQuality: @(q)}));
    CGImageDestinationFinalize(d); CFRelease(d);
}

#pragma mark 一格画面

@interface Shot : NSObject { @public CVPixelBufferRef px; double t; int n; float sharp; CGAffineTransform turn; } @end
@implementation Shot - (void)dealloc { if (px) CVPixelBufferRelease(px); } @end

enum { SY = 32 * 18, SC = 16 * 9 * 2, SIG = SY + SC };

static void feel(CVPixelBufferRef p, float *o) {
    CVPixelBufferLockBaseAddress(p, 1);
    const uint8_t *y = CVPixelBufferGetBaseAddressOfPlane(p, 0), *c = CVPixelBufferGetBaseAddressOfPlane(p, 1);
    size_t yb = CVPixelBufferGetBytesPerRowOfPlane(p, 0), cb = CVPixelBufferGetBytesPerRowOfPlane(p, 1), W = CVPixelBufferGetWidth(p), H = CVPixelBufferGetHeight(p);
    for (int j = 0; j < 18; j++) for (int i = 0; i < 32; i++) {
        float s = 0; for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++) s += y[(size_t)((j + (b + .5) / 4) / 18 * H) * yb + (size_t)((i + (a + .5) / 4) / 32 * W)];
        o[j * 32 + i] = s / 16;
    }
    for (int j = 0; j < 9; j++) for (int i = 0; i < 16; i++) {
        float u = 0, v = 0; for (int b = 0; b < 3; b++) for (int a = 0; a < 3; a++) { const uint8_t *q = c + (size_t)((j + (b + .5) / 3) / 9 * (H / 2)) * cb + (size_t)((i + (a + .5) / 3) / 16 * (W / 2)) * 2; u += q[0]; v += q[1]; }
        o[SY + (j * 16 + i) * 2] = u / 9; o[SY + (j * 16 + i) * 2 + 1] = v / 9;
    }
    CVPixelBufferUnlockBaseAddress(p, 1);
}
static float apart(const float *a, const float *b) { float y = 0, c = 0; for (int i = 0; i < SY; i++) y += fabsf(a[i] - b[i]); for (int i = SY; i < SIG; i++) c += fabsf(a[i] - b[i]); return y / SY + c / SC * 1.5f; }
static float crisp(CVPixelBufferRef p) {
    CVPixelBufferLockBaseAddress(p, 1); const uint8_t *y = CVPixelBufferGetBaseAddressOfPlane(p, 0); size_t bp = CVPixelBufferGetBytesPerRowOfPlane(p, 0), W = CVPixelBufferGetWidth(p), H = CVPixelBufferGetHeight(p); double e = 0; long n = 0;
    for (size_t j = 2; j + 2 < H; j += 3) for (size_t i = 2; i + 2 < W; i += 2) { const uint8_t *q = y + j * bp + i; int l = 4 * q[0] - q[-1] - q[1] - q[-(long)bp] - q[bp]; e += l * l; n++; }
    CVPixelBufferUnlockBaseAddress(p, 1); return n ? sqrt(e / n) : 0;
}

@interface Film : NSObject { @public double dur, fps; int w, h, frames, segs; NSString *why; } @end
@implementation Film @end
typedef void (^Take)(int seg, BOOL end, NSArray<Shot *> *shots, Shot *first, Shot *last);



enum { AHEAD = 4 };
static Film *readFilm(NSString *path, BOOL lean, Take take) {                 
    Film *f = [Film new]; AVURLAsset *a = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:path] options:nil]; AVAssetTrack *tr = [a tracksWithMediaType:AVMediaTypeVideo].firstObject;
    if (!tr) { f->why = @"No video track"; return f; }
    CGSize ns = tr.naturalSize; double k = MIN(1, 1920 / MAX(MAX(ns.width, ns.height), 1)); int w = MAX(2, (int)round(ns.width * k / 2) * 2), h = MAX(2, (int)round(ns.height * k / 2) * 2); CGAffineTransform turn = tr.preferredTransform;
    NSMutableDictionary *set = [@{(id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)} mutableCopy]; if (k < 1) { set[(id)kCVPixelBufferWidthKey] = @(w); set[(id)kCVPixelBufferHeightKey] = @(h); }
    AVAssetReader *r = [AVAssetReader assetReaderWithAsset:a error:nil]; AVAssetReaderTrackOutput *o = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:tr outputSettings:set]; o.alwaysCopiesSampleData = NO;
    if (!r || ![r canAddOutput:o]) { f->why = @"Can't open"; return f; } [r addOutput:o]; if (![r startReading]) { f->why = @"Unsupported codec"; return f; }
    const int N = AHEAD * 2 + 2; float (*sig)[SIG] = malloc(sizeof(float) * SIG * N), dif[64] = {0}; NSMutableArray<Shot *> *wait = [NSMutableArray new];
    __block NSMutableArray<Shot *> *kept = [NSMutableArray new]; __block Shot *first = nil, *prev = nil, *slot = nil; __block int seg = 0; __block double gap = .75, slotAt = 0, judged = -9; int most = MAX(8, (int)(56e6 / (w * h * 1.5))); most = MIN(most, 26);
    void (^close)(BOOL) = ^(BOOL end) { if (slot) [kept addObject:slot]; if (first) take(seg, end, kept, first, prev); kept = [NSMutableArray new]; slot = nil; first = nil; judged = -9; gap = .75; };
    void (^commit)(Shot *, BOOL) = ^(Shot *s, BOOL cut) {
        if (cut) { close(NO); seg++; }
        if (!first) { first = s; slotAt = s->t; }
        if (s->t - slotAt >= gap - 1e-3) { if (slot) [kept addObject:slot]; slot = nil; slotAt = s->t; judged = -9; if (kept.count >= most) { NSMutableArray *half = [NSMutableArray new]; for (NSUInteger i = 0; i + 1 < kept.count; i += 2) [half addObject:kept[i]->sharp >= kept[i + 1]->sharp ? kept[i] : kept[i + 1]]; kept = half; gap *= 2; } }
        if (!lean && s->t - judged >= .14) { judged = s->t; s->sharp = crisp(s->px); if (!slot || s->sharp > slot->sharp) slot = s; }
        prev = s;
    };
    CMSampleBufferRef b; int n = 0, lastCut = 0; double t0 = 0, t = 0;
    for (;;) @autoreleasepool {
        b = [o copyNextSampleBuffer]; if (!b) break; CVPixelBufferRef p = CMSampleBufferGetImageBuffer(b);
        if (p) {
            double pt = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(b)); if (!n) t0 = pt; t = pt - t0;
            Shot *s = [Shot new]; s->px = CVPixelBufferRetain(p); s->t = t; s->n = n; s->turn = turn; feel(p, sig[n % N]); dif[n % 64] = n ? apart(sig[n % N], sig[(n - 1) % N]) : 0; [wait addObject:s];
            if (wait.count > AHEAD) {
                Shot *c = wait[0]; [wait removeObjectAtIndex:0]; int m = c->n; float d = dif[m % 64], side = .4; BOOL cut = NO;
                if (m - lastCut > 6 && c->t > .25 && d > 11) {
                    for (int q = MAX(1, m - AHEAD); q <= m + AHEAD; q++) if (q != m) side = MAX(side, dif[q % 64]);
                    cut = d > side * 2.6 && apart(sig[(m + AHEAD - 1) % N], sig[(m - 1) % N]) > d * .5;
                }
                if (cut) lastCut = m; commit(c, cut);
            }
            n++;
        }
        CFRelease(b);
    }
    for (Shot *s in wait) commit(s, NO); close(YES); free(sig);
    f->dur = CMTimeGetSeconds(tr.timeRange.duration); f->frames = n; f->segs = seg + 1; f->fps = n > 1 && t > 0 ? (n - 1) / t : 0; f->w = w; f->h = h;
    if (!n) f->why = @"Could not decode video"; else if (r.status == AVAssetReaderStatusFailed) f->why = @"The clip ended early"; return f;
}

static CIImage *upright(CIImage *c, CGAffineTransform t) {          
    if (CGAffineTransformIsIdentity(t)) return c;
    CGAffineTransform q = CGAffineTransformMake(t.a, -t.b, -t.c, t.d, 0, 0);
    c = [c imageByApplyingTransform:q]; return [c imageByApplyingTransform:CGAffineTransformMakeTranslation(-c.extent.origin.x, -c.extent.origin.y)];
}

#pragma mark 找头

enum { LE, RE, NO_, LT, RT, LM, RM, LB, RB, KP };
enum { BD = 16 };
typedef struct {
    int fr, trk; char kind; P2 b[BD]; float bc[BD];  P2 p[KP]; float c[KP]; double conf;
    P2 mid; double size, roll, front, q; CGRect face;
} Head;


static const double REF[KP][2] = {{.205, 0}, {-.205, 0}, {0, .235}, {.44, -.60}, {-.44, -.60}, {.40, -.36}, {-.40, -.36}, {.33, -.17}, {-.33, -.17}};
static const double REFH[KP][2] = {{.21, 0}, {-.21, 0}, {0, .30}, {0, 0}, {0, 0}, {0, 0}, {0, 0}, {.52, .10}, {-.52, .10}};     

static BOOL settle(Head *h) {                                    
    const double (*ref)[2] = h->kind == 'p' ? REFH : REF; double least = h->kind == 'p' ? .15 : .3;
    int n = 0; double cf = 0, v[36]; int m = 0;
    for (int i = 0; i < KP; i++) if (h->c[i] >= least) { n++; cf += h->c[i]; }
    if (n < (h->kind == 'p' ? 3 : 4)) return NO;
    for (int i = 0; i < KP; i++) for (int j = i + 1; j < KP; j++) if (h->c[i] >= least && h->c[j] >= least) {
        double d = hypot(ref[i][0] - ref[j][0], ref[i][1] - ref[j][1]); if (d > .15) v[m++] = hyp(h->p[i], h->p[j]) / d;
    }
    if (!m) return NO;
    for (int i = 1; i < m; i++) for (int j = i; j && v[j] < v[j - 1]; j--) { double t = v[j]; v[j] = v[j - 1]; v[j - 1] = t; }
    h->size = v[(int)((m - 1) * .75)]; h->conf = cf / n;             
    BOOL l = h->c[LE] >= least, r = h->c[RE] >= least, no = h->c[NO_] >= least; P2 e; double ang = 0;
    if (l && r) { e = (P2){(h->p[LE].x + h->p[RE].x) / 2, (h->p[LE].y + h->p[RE].y) / 2}; ang = atan2(h->p[LE].y - h->p[RE].y, h->p[LE].x - h->p[RE].x); }
    else if (l || r) e = l ? h->p[LE] : h->p[RE];
    else { double x = 0, y = 0; int z = 0; for (int i = 0; i < KP; i++) if (h->c[i] >= least) { x += h->p[i].x; y += h->p[i].y; z++; } e = (P2){x / z, y / z}; }
    if (h->kind != 'p' && l && r) {                                  
        double ex = 0, ey = 0; int z = 0; for (int i = LT; i <= RB; i++) if (h->c[i] >= least) { ex += h->p[i].x - e.x; ey += h->p[i].y - e.y; z++; }
        if (z && (ex * -sin(ang) + ey * cos(ang)) > 0) return NO;
    }
    double de = l && r ? hyp(h->p[LE], h->p[RE]) / h->size / .41 : 0, off = 1;
    if (l && r && no) { double ux = cos(ang), uy = sin(ang), dx = h->p[NO_].x - e.x, dy = h->p[NO_].y - e.y; off = fabs(dx * ux + dy * uy) / MAX(1, hyp(h->p[LE], h->p[RE])); }
    h->front = ramp(de, .3, .85) * (1 - ramp(off, .12, .6)) * (l && r ? MIN(h->c[LE], h->c[RE]) : 0);
    h->roll = de > .45 && off < .75 ? ang : 0;                       
    h->mid = e;
    return YES;
}

static void addHead(NSMutableData *all, Head h) {                  
    Head *q = all.mutableBytes; int n = (int)(all.length / sizeof(Head));
    for (int i = 0; i < n; i++) {
        if (q[i].fr != h.fr || q[i].kind == 'x' || (q[i].kind == 'p') != (h.kind == 'p')) continue;
        if (hyp(q[i].mid, h.mid) < .4 * MAX(q[i].size, h.size)) { if (h.conf > q[i].conf + .02) { if (q[i].kind == 'd') h.kind = 'd'; q[i] = h; } return; }
    }
    [all appendBytes:&h length:sizeof h];
}


enum { POSE = 1, NAME = 2, FACE = 4, BODY = 8, ALL = 15 };                 
static void look(CIContext *cx, CIImage *im, CGRect part, double pad, int what, int fr, NSMutableData *heads, NSMutableArray *animals) {
    if (@available(macOS 14.0, *)) {} else return;
    if (@available(macOS 14.0, *)) {
        double H = im.extent.size.height, S = MAX(part.size.width, part.size.height) * pad;
        CGRect r = pad > 1 ? CGRectMake(CGRectGetMidX(part) - S / 2, CGRectGetMidY(part) - S / 2, S, S) : part;      
        CGRect rb = CGRectMake(r.origin.x, H - CGRectGetMaxY(r), r.size.width, r.size.height);
        double k = MIN(1, 1280 / MAX(r.size.width, r.size.height));
        CIImage *c = pad > 1 ? [[im imageByCroppingToRect:CGRectMake(part.origin.x, H - CGRectGetMaxY(part), part.size.width, part.size.height)] imageByCompositingOverImage:[CIImage imageWithColor:[CIColor colorWithRed:.5 green:.5 blue:.5]]] : im;
        c = [[c imageByCroppingToRect:rb] imageByApplyingTransform:CGAffineTransformMakeTranslation(-rb.origin.x, -rb.origin.y)];
        if (k < 1) c = [c imageByApplyingTransform:CGAffineTransformMakeScale(k, k)];
        CGImageRef g = [cx createCGImage:c fromRect:CGRectIntegral(c.extent) format:kCIFormatRGBA8 colorSpace:srgb()]; if (!g) return;
        VNDetectAnimalBodyPoseRequest *ap = [VNDetectAnimalBodyPoseRequest new]; VNDetectHumanBodyPoseRequest *bp = [VNDetectHumanBodyPoseRequest new];
        VNDetectFaceLandmarksRequest *fl = [VNDetectFaceLandmarksRequest new]; VNRecognizeAnimalsRequest *ra = [VNRecognizeAnimalsRequest new];
        VNImageRequestHandler *h = [[VNImageRequestHandler alloc] initWithCGImage:g options:@{}]; CGImageRelease(g);
        NSMutableArray *ask = [NSMutableArray new]; if (what & POSE) [ask addObject:ap]; if (what & NAME) [ask addObject:ra]; if (what & FACE) [ask addObject:fl]; if (what & BODY) [ask addObject:bp];
        [h performRequests:ask error:nil];
        P2 (^at)(CGPoint) = ^P2(CGPoint q) { return (P2){r.origin.x + q.x * r.size.width, r.origin.y + (1 - q.y) * r.size.height}; };
        for (VNRecognizedObjectObservation *o in ra.results) {
            P2 a = at(CGPointMake(CGRectGetMinX(o.boundingBox), CGRectGetMaxY(o.boundingBox))), b = at(CGPointMake(CGRectGetMaxX(o.boundingBox), CGRectGetMinY(o.boundingBox)));
            [animals addObject:@[@(a.x), @(a.y), @(b.x), @(b.y), @(o.confidence), o.labels.firstObject.identifier ?: @"Cat"]];
        }
        NSArray *an = @[VNAnimalBodyPoseObservationJointNameLeftEye, VNAnimalBodyPoseObservationJointNameRightEye, VNAnimalBodyPoseObservationJointNameNose,
            VNAnimalBodyPoseObservationJointNameLeftEarTop, VNAnimalBodyPoseObservationJointNameRightEarTop, VNAnimalBodyPoseObservationJointNameLeftEarMiddle,
            VNAnimalBodyPoseObservationJointNameRightEarMiddle, VNAnimalBodyPoseObservationJointNameLeftEarBottom, VNAnimalBodyPoseObservationJointNameRightEarBottom];
        NSArray *bn = @[VNAnimalBodyPoseObservationJointNameNeck, VNAnimalBodyPoseObservationJointNameLeftFrontElbow, VNAnimalBodyPoseObservationJointNameLeftFrontKnee, VNAnimalBodyPoseObservationJointNameLeftFrontPaw, VNAnimalBodyPoseObservationJointNameRightFrontElbow,
            VNAnimalBodyPoseObservationJointNameRightFrontKnee, VNAnimalBodyPoseObservationJointNameRightFrontPaw, VNAnimalBodyPoseObservationJointNameLeftBackElbow, VNAnimalBodyPoseObservationJointNameLeftBackKnee, VNAnimalBodyPoseObservationJointNameLeftBackPaw,
            VNAnimalBodyPoseObservationJointNameRightBackElbow, VNAnimalBodyPoseObservationJointNameRightBackKnee, VNAnimalBodyPoseObservationJointNameRightBackPaw, VNAnimalBodyPoseObservationJointNameTailTop, VNAnimalBodyPoseObservationJointNameTailMiddle, VNAnimalBodyPoseObservationJointNameTailBottom];
        for (VNAnimalBodyPoseObservation *o in ap.results) {
            NSDictionary *d = [o recognizedPointsForJointsGroupName:VNAnimalBodyPoseObservationJointsGroupNameHead error:nil];
            Head q = {.fr = fr, .kind = 'c', .trk = -1}; int limbs = 0; NSDictionary *bd = [o recognizedPointsForJointsGroupName:VNAnimalBodyPoseObservationJointsGroupNameAll error:nil];
            for (int i = 0; i < BD; i++) { VNRecognizedPoint *p = bd[bn[i]]; if (p) { q.b[i] = at(p.location); q.bc[i] = p.confidence; limbs += p.confidence > .4; } }
            for (int i = 0; i < KP; i++) { VNRecognizedPoint *p = d[an[i]]; if (p) { q.p[i] = at(p.location); q.c[i] = p.confidence; } }
            if (settle(&q)) addHead(heads, q); else if (limbs >= 4) { q.kind = 'x'; q.size = 0; q.trk = -2; [heads appendBytes:&q length:sizeof q]; }   
        }
        for (VNFaceObservation *o in fl.results) {
            CGRect b = o.boundingBox; Head q = {.fr = fr, .kind = 'p', .trk = -1}; if (o.confidence < .5) continue;
            P2 a = at(CGPointMake(CGRectGetMinX(b), CGRectGetMaxY(b))), z = at(CGPointMake(CGRectGetMaxX(b), CGRectGetMinY(b)));
            VNFaceLandmarkRegion2D *rg[3] = {o.landmarks.rightEye, o.landmarks.leftEye, o.landmarks.nose}; int slot[3] = {LE, RE, NO_};
            for (int i = 0; i < 3; i++) if (rg[i].pointCount) {
                double x = 0, y = 0; for (int j = 0; j < rg[i].pointCount; j++) { x += rg[i].normalizedPoints[j].x; y += rg[i].normalizedPoints[j].y; }
                x /= rg[i].pointCount; y /= rg[i].pointCount; q.p[slot[i]] = at(CGPointMake(b.origin.x + x * b.size.width, b.origin.y + y * b.size.height)); q.c[slot[i]] = .9;
            }
            if (!settle(&q)) { q.mid = (P2){(a.x + z.x) / 2, a.y + (z.y - a.y) * .38}; }
            q.size = (z.y - a.y) * 1.02; q.conf = .95 * o.confidence; double yaw = fabs(o.yaw.doubleValue); q.front = 1 - ramp(yaw, .35, 1.4); if (o.roll) q.roll = fabs(o.roll.doubleValue) < 1.2 ? -o.roll.doubleValue : 0;
            q.face = CGRectMake(a.x, a.y, z.x - a.x, z.y - a.y); addHead(heads, q);
        }
        NSArray *hn = @[VNHumanBodyPoseObservationJointNameLeftEye, VNHumanBodyPoseObservationJointNameRightEye, VNHumanBodyPoseObservationJointNameNose, @"", @"", @"", @"", VNHumanBodyPoseObservationJointNameLeftEar, VNHumanBodyPoseObservationJointNameRightEar];
        for (VNHumanBodyPoseObservation *o in bp.results) {          
            NSDictionary *d = [o recognizedPointsForJointsGroupName:VNHumanBodyPoseObservationJointsGroupNameFace error:nil]; Head q = {.fr = fr, .kind = 'p', .trk = -1};
            for (int i = 0; i < KP; i++) { VNRecognizedPoint *p = d[hn[i]]; if (p) { q.p[i] = at(p.location); q.c[i] = p.confidence; } }
            if (q.c[NO_] < .3 || (q.c[LE] < .3 && q.c[RE] < .3) || !settle(&q)) continue;
            q.size *= 1.0; q.conf *= .8; addHead(heads, q);
        }
    }
}

#pragma mark 裁、抠、量

typedef struct { P2 c; double b, roll; int s; } Box;                 

static Box boxOf(const Head *h, double grow) {
    double up = h->kind == 'p' ? -.06 : .10, k = h->kind == 'p' ? 2.15 : 1.75;     
    Box b = {.b = h->size * k * grow, .roll = h->roll};
    double x = 0, y = -up * h->size; b.c = (P2){h->mid.x + x * cos(b.roll) - y * sin(b.roll), h->mid.y + x * sin(b.roll) + y * cos(b.roll)};
    if (h->front < .3 && h->c[NO_] > .3) { double dx = h->p[NO_].x - h->mid.x; b.c.x -= lim(dx, -.35 * h->size, .35 * h->size) * .7; }   
    b.s = (int)lim(round(b.b / 2) * 2, 64, 640);
    return b;
}
static CGAffineTransform intoBox(Box b, double H, int s) {            
    CGAffineTransform t = CGAffineTransformMakeTranslation(-b.c.x, -(H - b.c.y));
    t = CGAffineTransformConcat(t, CGAffineTransformMakeRotation(b.roll)); double k = s / b.b;
    t = CGAffineTransformConcat(t, CGAffineTransformMakeScale(k, k)); return CGAffineTransformConcat(t, CGAffineTransformMakeTranslation(s / 2.0, s / 2.0));
}
static P2 toBox(Box b, P2 p) {                                        
    double dx = p.x - b.c.x, dy = p.y - b.c.y, c = cos(-b.roll), s = sin(-b.roll); return (P2){.5 + (dx * c - dy * s) / b.b, .5 + (dx * s + dy * c) / b.b};
}

static void grab(CIContext *cx, CIImage *c, int s, uint8_t *o) { [cx render:c toBitmap:o rowBytes:s * 4 bounds:CGRectMake(0, 0, s, s) format:kCIFormatRGBA8 colorSpace:srgb()]; }


static void walk(const uint8_t *rgb, const float *m, int s, const uint8_t *seed, float *d) {
    for (int i = 0; i < s * s; i++) d[i] = seed[i] ? 0 : 1e6;
    static const int nx[4] = {-1, 0, 1, -1}, ny[4] = {0, -1, -1, -1}; static const float len[4] = {1, 1, 1.414, 1.414};
    for (int pass = 0; pass < 6; pass++) { int fw = pass % 2 == 0;
        for (int a = 0; a < s * s; a++) { int i = fw ? a : s * s - 1 - a, x = i % s, y = i / s; float best = d[i];
            for (int k = 0; k < 4; k++) { int X = x + (fw ? nx[k] : -nx[k]), Y = y + (fw ? ny[k] : -ny[k]); if (X < 0 || Y < 0 || X >= s || Y >= s) continue; int j = Y * s + X; if (d[j] >= best) continue;
                float dr = rgb[i * 4] - rgb[j * 4], dg = rgb[i * 4 + 1] - rgb[j * 4 + 1], db = rgb[i * 4 + 2] - rgb[j * 4 + 2];
                float c = d[j] + len[k] * (1 + .22f * sqrtf(dr * dr + dg * dg + db * db)) * (m[i] < .3 ? 6 : 1); if (c < best) best = c; }
            d[i] = best; } }
}
static void dab(uint8_t *g, int s, P2 p, double r) { for (int y = MAX(0, (p.y - r) * s); y <= MIN(s - 1, (p.y + r) * s); y++) for (int x = MAX(0, (p.x - r) * s); x <= MIN(s - 1, (p.x + r) * s); x++) if (hypot((x + .5) / s - p.x, (y + .5) / s - p.y) <= r) g[y * s + x] = 1; }
static void dabHead(uint8_t *g, int s, Box b, const Head *h) {
    double least = h->kind == 'p' ? .15 : .3, k = h->size / b.b; P2 mid = toBox(b, h->mid); dab(g, s, mid, .10 * k);
    for (int i = 0; i < KP; i++) if (h->c[i] >= least) { P2 e = toBox(b, h->p[i]); double stop = i >= LT && h->kind != 'p' ? .86 : 1; for (double u = .15; u <= stop; u += .06) dab(g, s, (P2){mid.x + (e.x - mid.x) * u, mid.y + (e.y - mid.y) * u}, .035 * k); }
}
static void dabBody(uint8_t *g, int s, Box b, const Head *h, double r) { for (int i = 0; i < BD; i++) if (h->bc[i] >= .45) dab(g, s, toBox(b, h->b[i]), r / b.b); if (h->bc[0] >= .45 && h->size > 0) { P2 a = toBox(b, h->mid), z = toBox(b, h->b[0]); for (double u = .3; u < 1; u += .1) dab(g, s, (P2){a.x + (z.x - a.x) * u, a.y + (z.y - a.y) * u}, r / b.b); } }
static BOOL other(const Head *me, const Head *h) {                    
    if (h == me || h->fr != me->fr) return NO; double r = me->size;
    if (h->kind == 'x') { int same = 0; for (int i = 0; i < BD; i++) if (h->bc[i] > .4 && ((me->bc[i] > .3 && hyp(h->b[i], me->b[i]) < .5 * r) || hyp(h->b[i], me->mid) < .7 * r)) same++; if (same) return NO; for (int i = 0; i < BD; i++) if (h->bc[i] > .4 && hyp(h->b[i], me->mid) < 3 * r) return YES; return NO; }
    double d = hyp(h->mid, me->mid); return h->conf >= .35 && d > .45 * r && d < 5 * MAX(r, h->size);
}
static void blur(float *v, int s, int r) {                            
    float *t = malloc(sizeof(float) * s); for (int rep = 0; rep < 2; rep++) for (int ax = 0; ax < 2; ax++) for (int a = 0; a < s; a++) {
        int st = ax ? s : 1, of = ax ? a : a * s; float sum = 0; for (int i = -r; i <= r; i++) sum += v[of + (int)lim(i, 0, s - 1) * st];
        for (int i = 0; i < s; i++) { t[i] = sum / (2 * r + 1); sum += v[of + MIN(s - 1, i + r + 1) * st] - v[of + MAX(0, i - r) * st]; } for (int i = 0; i < s; i++) v[of + i * st] = t[i]; } free(t);
}


enum { G = 224 }; static const double WIDE = 1.9;                    
static float *matte(CIContext *cx, CIImage *im, Box b, int s, const Head *me, const Head *all, int n, double *near) {
    *near = 0; double W = im.extent.size.width, H = im.extent.size.height; int others = 0;
    for (int i = 0; i < n; i++) { const Head *h = all + i; if (!other(me, h)) continue; others++; if (h->size > 0) *near = MAX(*near, ramp(1.6 - hyp(h->mid, me->mid) / ((h->size + me->size) / 2), 0, 1)); }
    if (@available(macOS 14.0, *)) {} else return NULL;
    double c_ = fabs(cos(b.roll)) + fabs(sin(b.roll)), half = b.b * (others ? WIDE : 1.3) * MIN(c_, 1.25) / 2, x0 = floor(MAX(0, b.c.x - half)), y0 = floor(MAX(0, b.c.y - half)), x1 = ceil(MIN(W, b.c.x + half)), y1 = ceil(MIN(H, b.c.y + half)); if (x1 - x0 < 24 || y1 - y0 < 24) return NULL;
    double k = MIN(2.5, 768 / MAX(x1 - x0, y1 - y0)); int cw = (x1 - x0) * k, ch = (y1 - y0) * k; CIImage *c = [[[im imageByCroppingToRect:CGRectMake(x0, H - y1, x1 - x0, y1 - y0)] imageByApplyingTransform:CGAffineTransformMakeTranslation(-x0, -(H - y1))] imageByApplyingTransform:CGAffineTransformMakeScale(k, k) highQualityDownsample:YES];
    CGImageRef cg = [cx createCGImage:c fromRect:CGRectMake(0, 0, cw, ch) format:kCIFormatRGBA8 colorSpace:srgb()]; if (!cg) return NULL; float *m = NULL;
    if (@available(macOS 14.0, *)) {
        VNGenerateForegroundInstanceMaskRequest *q = [VNGenerateForegroundInstanceMaskRequest new]; VNImageRequestHandler *h = [[VNImageRequestHandler alloc] initWithCGImage:cg options:@{}]; [h performRequests:@[q] error:nil]; VNInstanceMaskObservation *o = q.results.firstObject; if (!o) { CGImageRelease(cg); return NULL; }
        P2 (^spot)(double, double, double) = ^P2(double x, double y, double z) { double dx = (x - .5) * b.b * z, dy = (y - .5) * b.b * z; return (P2){b.c.x + dx * cos(b.roll) - dy * sin(b.roll), b.c.y + dx * sin(b.roll) + dy * cos(b.roll)}; };   
        CVPixelBufferRef L = o.instanceMask; CVPixelBufferLockBaseAddress(L, 1); int lw = (int)CVPixelBufferGetWidth(L), lh = (int)CVPixelBufferGetHeight(L); size_t bp = CVPixelBufferGetBytesPerRow(L); const uint8_t *lp = CVPixelBufferGetBaseAddress(L); uint8_t *sd = calloc(96 * 96, 1); dabHead(sd, 96, b, me); long hit[256] = {0}, tot = 0;
        for (int y = 0; y < 96; y++) for (int x = 0; x < 96; x++) if (sd[y * 96 + x]) { P2 p = spot((x + .5) / 96, (y + .5) / 96, 1); int X = (p.x - x0) / (x1 - x0) * lw, Y = (p.y - y0) / (y1 - y0) * lh; if (X < 0 || Y < 0 || X >= lw || Y >= lh) continue; hit[lp[Y * bp + X]]++; tot++; } CVPixelBufferUnlockBaseAddress(L, 1); free(sd);
        NSMutableIndexSet *mine = [NSMutableIndexSet new]; for (int i = 1; i < 256; i++) if (hit[i] > tot * .12) [mine addIndex:i]; CVPixelBufferRef mk = mine.count ? [o generateScaledMaskForImageForInstances:mine fromRequestHandler:h error:nil] : NULL; if (!mk) { CGImageRelease(cg); return NULL; }
        CVPixelBufferLockBaseAddress(mk, 1); int mw = (int)CVPixelBufferGetWidth(mk), mh = (int)CVPixelBufferGetHeight(mk); size_t mb = CVPixelBufferGetBytesPerRow(mk) / 4; const float *mp = CVPixelBufferGetBaseAddress(mk);
        CVPixelBufferRef hum = NULL; if (me->kind != 'p') for (int i = 0; i < n && !hum; i++) if (all[i].kind == 'p' && other(me, all + i)) {      
            VNGeneratePersonSegmentationRequest *r = [VNGeneratePersonSegmentationRequest new]; r.qualityLevel = VNGeneratePersonSegmentationRequestQualityLevelBalanced; r.outputPixelFormat = kCVPixelFormatType_OneComponent8; [h performRequests:@[r] error:nil]; hum = r.results.firstObject.pixelBuffer; if (!hum) break; CVPixelBufferRetain(hum); CVPixelBufferLockBaseAddress(hum, 1); }
        int hw = hum ? (int)CVPixelBufferGetWidth(hum) : 0, hh_ = hum ? (int)CVPixelBufferGetHeight(hum) : 0; size_t hb = hum ? CVPixelBufferGetBytesPerRow(hum) : 0; const uint8_t *hp = hum ? CVPixelBufferGetBaseAddress(hum) : NULL;
        double (^person)(P2) = ^double(P2 p) { double u = lim((p.x - x0) / (x1 - x0) * hw - .5, 0, hw - 1.001), v = lim((p.y - y0) / (y1 - y0) * hh_ - .5, 0, hh_ - 1.001); int i = u, j = v; double a = u - i, w = v - j; return ((hp[j * hb + i] * (1 - a) + hp[j * hb + i + 1] * a) * (1 - w) + (hp[(j + 1) * hb + i] * (1 - a) + hp[(j + 1) * hb + i + 1] * a) * w) / 255; };
        if (hum) { uint8_t *sd = calloc(96 * 96, 1); dabHead(sd, 96, b, me); double v = 0; int c = 0; for (int i = 0; i < 96 * 96; i++) if (sd[i]) { v += person(spot((i % 96 + .5) / 96, (i / 96 + .5) / 96, 1)); c++; } free(sd); if (v > .25 * c) hw = 0; }      
        BOOL trim = hum && hw; double soft = b.b * .012; float (^at)(P2) = ^float(P2 p) { double e = MIN(MIN(p.x, W - p.x), MIN(p.y, H - p.y)); if (e <= 0 || p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return 0; double u = lim((p.x - x0) / (x1 - x0) * mw - .5, 0, mw - 1.001), v = lim((p.y - y0) / (y1 - y0) * mh - .5, 0, mh - 1.001); int i = u, j = v; double a = u - i, w = v - j; return ((mp[j * mb + i] * (1 - a) + mp[j * mb + i + 1] * a) * (1 - w) + (mp[(j + 1) * mb + i] * (1 - a) + mp[(j + 1) * mb + i + 1] * a) * w) * ramp(e, 0, soft) * (trim ? 1 - ramp(person(p), .3, .7) : 1); };
        m = malloc(s * s * 4); for (int y = 0; y < s; y++) for (int x = 0; x < s; x++) m[y * s + x] = at(spot((x + .5) / s, (y + .5) / s, 1));
        double z = others ? WIDE : 1; Box wb = b; wb.b *= z; uint8_t *me_ = calloc(G * G, 1), *th = calloc(G * G, 1), *lo = calloc(G * G, 4); float *ml = malloc(G * G * 4), *dm = malloc(G * G * 4), *dt = malloc(G * G * 4), *kk = malloc(G * G * 4); dabHead(me_, G, wb, me);
        for (int y = 0; y < G; y++) for (int x = 0; x < G; x++) ml[y * G + x] = at(spot((x + .5) / G, (y + .5) / G, z)); for (int i = 0; i < G * G; i++) kk[i] = 1;
        if (others) {
            CIImage *t = [[im imageByClampingToExtent] imageByApplyingTransform:intoBox(wb, H, G) highQualityDownsample:YES]; grab(cx, t, G, lo); for (int i = 0; i < n; i++) { const Head *hh = all + i; if (!other(me, hh)) continue; if (hh->size > 0) dabHead(th, G, wb, hh); dabBody(th, G, wb, hh, .05 * me->size); } dabBody(me_, G, wb, me, .05 * me->size);
            for (int i = 0; i < G * G; i++) if (me_[i]) th[i] = 0; walk(lo, ml, G, me_, dm); walk(lo, ml, G, th, dt); for (int i = 0; i < G * G; i++) kk[i] = ramp((dt[i] - dm[i]) / (6 + .06 * (dt[i] + dm[i])), -.5, .5);
        }
        { int *st = malloc(G * G * 8), top = 0; uint8_t *on = calloc(G * G, 1); for (int i = 0; i < G * G; i++) if (me_[i] && ml[i] * kk[i] > .4) { on[i] = 1; st[top++] = i; }           
          while (top) { int i = st[--top], x = i % G, y = i / G, nb[4] = {x ? i - 1 : -1, x < G - 1 ? i + 1 : -1, y ? i - G : -1, y < G - 1 ? i + G : -1}; for (int q = 0; q < 4; q++) if (nb[q] >= 0 && !on[nb[q]] && ml[nb[q]] * kk[nb[q]] > .4) { on[nb[q]] = 1; st[top++] = nb[q]; } }
          for (int y = 0; y < G; y++) for (int x = 0; x < G; x++) { int v = 0; for (int a = -2; a <= 2 && !v; a++) for (int e = -2; e <= 2 && !v; e++) { int X = x + e, Y = y + a; if (X >= 0 && Y >= 0 && X < G && Y < G) v = on[Y * G + X]; } if (!v) kk[y * G + x] = 0; } free(st); free(on); }
        blur(kk, G, 1);
        for (int y = 0; y < s; y++) for (int x = 0; x < s; x++) { double u = lim((((x + .5) / s - .5) / z + .5) * G - .5, 0, G - 1.001), v = lim((((y + .5) / s - .5) / z + .5) * G - .5, 0, G - 1.001); int i = u, j = v; double a = u - i, e = v - j; double w = (kk[j * G + i] * (1 - a) + kk[j * G + i + 1] * a) * (1 - e) + (kk[(j + 1) * G + i] * (1 - a) + kk[(j + 1) * G + i + 1] * a) * e; m[y * s + x] = ramp(m[y * s + x] * ramp(w, .15, .85), .06, .94); }
        CVPixelBufferUnlockBaseAddress(mk, 1); CVPixelBufferRelease(mk); if (hum) { CVPixelBufferUnlockBaseAddress(hum, 1); CVPixelBufferRelease(hum); } free(me_); free(th); free(lo); free(ml); free(dm); free(dt); free(kk);
    }
    CGImageRelease(cg); return m;
}

static CGImageRef cutout(const uint8_t *rgb, const float *m, int s) CF_RETURNS_RETAINED;
static CGImageRef cutout(const uint8_t *rgb, const float *m, int s) {  
    float *w = malloc(s * s * 4), *c[3]; int r = MAX(2, s / 70); for (int k = 0; k < 3; k++) c[k] = malloc(s * s * 4);
    for (int i = 0; i < s * s; i++) { w[i] = m[i] > .97 ? 1 : 0; for (int k = 0; k < 3; k++) c[k][i] = rgb[i * 4 + k] * w[i]; }
    blur(w, s, r); for (int k = 0; k < 3; k++) blur(c[k], s, r);
    NSMutableData *d = [NSMutableData dataWithLength:s * s * 4]; uint8_t *o = d.mutableBytes;
    for (int i = 0; i < s * s; i++) if (m[i] > .004) { double in = m[i] >= .97 || w[i] < .02 ? 0 : 1 - ramp(m[i], .6, .97) * .7; for (int k = 0; k < 3; k++) o[i * 4 + k] = lim(rgb[i * 4 + k] * (1 - in) + (w[i] >= .02 ? c[k][i] / w[i] : 0) * in, 0, 255); o[i * 4 + 3] = round(m[i] * 255); }
    free(w); for (int k = 0; k < 3; k++) free(c[k]);
    CGDataProviderRef p = CGDataProviderCreateWithCFData((__bridge CFDataRef)d); CGImageRef g = CGImageCreate(s, s, 8, 32, s * 4, srgb(), kCGImageAlphaLast | kCGBitmapByteOrderDefault, p, NULL, YES, kCGRenderingIntentDefault); CGDataProviderRelease(p); return g;
}

static NSString *printOf(CGImageRef g) {                               
    VNGenerateImageFeaturePrintRequest *q = [VNGenerateImageFeaturePrintRequest new]; q.imageCropAndScaleOption = VNImageCropAndScaleOptionScaleFill;
    [[[VNImageRequestHandler alloc] initWithCGImage:g options:@{}] performRequests:@[q] error:nil]; VNFeaturePrintObservation *o = q.results.firstObject; if (!o || o.elementType != VNElementTypeFloat) return @"";
    int n = (int)o.elementCount; const float *v = o.data.bytes; double s = 0; for (int i = 0; i < n; i++) s += v[i] * v[i]; s = sqrt(s) ?: 1; float *u = malloc(n * 4); for (int i = 0; i < n; i++) u[i] = v[i] / s; NSString *r = b64(u, n); free(u); return r;
}

#pragma mark 量

static void lab(const uint8_t *c, float *o) {
    static float g[256]; static dispatch_once_t once; dispatch_once(&once, ^{ for (int i = 0; i < 256; i++) { double v = i / 255.; g[i] = v <= .04045 ? v / 12.92 : pow((v + .055) / 1.055, 2.4); } });
    float r = g[c[0]], G = g[c[1]], b = g[c[2]], x = cbrtf((.4124f * r + .3576f * G + .1805f * b) / .9505f + 1e-4f), y = cbrtf(.2126f * r + .7152f * G + .0722f * b + 1e-4f), z = cbrtf((.0193f * r + .1192f * G + .9505f * b) / 1.089f + 1e-4f);
    o[0] = 116 * y - 16; o[1] = 500 * (x - y); o[2] = 200 * (y - z);
}


static NSArray *sceneOf(CIContext *cx, CIImage *im) {
    int w = 96, h = 64; CIImage *c = [im imageByApplyingTransform:CGAffineTransformMakeScale(384 / im.extent.size.width, 256 / im.extent.size.height) highQualityDownsample:YES]; CGImageRef g = [cx createCGImage:c fromRect:CGRectMake(0, 0, 384, 256) format:kCIFormatRGBA8 colorSpace:srgb()]; if (!g) return @[];
    uint8_t *px = calloc(w * h, 4), *fg = calloc(w * h, 1); CGContextRef q = CGBitmapContextCreate(px, w, h, 8, w * 4, srgb(), kCGImageAlphaNoneSkipLast); CGContextSetInterpolationQuality(q, kCGInterpolationHigh); CGContextDrawImage(q, CGRectMake(0, 0, w, h), g); CGContextRelease(q);
    if (@available(macOS 14.0, *)) { VNGenerateForegroundInstanceMaskRequest *r = [VNGenerateForegroundInstanceMaskRequest new]; [[[VNImageRequestHandler alloc] initWithCGImage:g options:@{}] performRequests:@[r] error:nil]; VNInstanceMaskObservation *o = r.results.firstObject;
        if (o) { CVPixelBufferRef L = o.instanceMask; CVPixelBufferLockBaseAddress(L, 1); int lw = (int)CVPixelBufferGetWidth(L), lh = (int)CVPixelBufferGetHeight(L); const uint8_t *lp = CVPixelBufferGetBaseAddress(L); size_t bp = CVPixelBufferGetBytesPerRow(L); for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) fg[y * w + x] = lp[(int)((y + .5) / h * lh) * bp + (int)((x + .5) / w * lw)] > 0; CVPixelBufferUnlockBaseAddress(L, 1); } }
    CGImageRelease(g); NSMutableArray *out = [NSMutableArray new];
    for (int j = 0; j < 4; j++) for (int i = 0; i < 6; i++) { double s[3] = {0}; int n = 0; for (int y = j * 16; y < j * 16 + 16; y++) for (int x = i * 16; x < i * 16 + 16; x++) if (!fg[y * w + x]) { float l[3]; lab(px + (y * w + x) * 4, l); for (int k = 0; k < 3; k++) s[k] += l[k]; n++; } for (int k = 0; k < 3; k++) [out addObject:R(n ? s[k] / n : 0, 1)]; [out addObject:R(n / 256., 2)]; }
    free(px); free(fg); return out;
}


static CGImageRef flat(const uint8_t *px, int s, double in, int F) CF_RETURNS_RETAINED;
static CGImageRef flat(const uint8_t *px, int s, double in, int F) {
    CGDataProviderRef p = CGDataProviderCreateWithData(NULL, px, s * s * 4, NULL); CGImageRef g = CGImageCreate(s, s, 8, 32, s * 4, srgb(), kCGImageAlphaNoneSkipLast, p, NULL, YES, kCGRenderingIntentDefault); CGDataProviderRelease(p);
    double e = s * (1 - in) / 2; CGImageRef part = CGImageCreateWithImageInRect(g, CGRectMake(e, e, s * in, s * in)); CGContextRef q = CGBitmapContextCreate(NULL, F, F, 8, F * 4, srgb(), kCGImageAlphaNoneSkipLast); CGContextSetInterpolationQuality(q, kCGInterpolationHigh); CGContextDrawImage(q, CGRectMake(0, 0, F, F), part);
    CGImageRef z = CGBitmapContextCreateImage(q); CGContextRelease(q); CGImageRelease(part); CGImageRelease(g); return z;
}
static void measure(CIContext *cx, NSMutableDictionary *f, const uint8_t *rgb, const float *m, int s, Box b, const Head *h, CGSize frame) {
    int T = 32; uint8_t *o = malloc(s * s * 4); double bg[3] = {0}, fg[3] = {0}; long nb = 0, nf = 0;
    for (int y = 0; y < s; y++) for (int x = 0; x < s; x++) { int i = y * s + x; float a = m ? m[i] : 1; for (int k = 0; k < 3; k++) o[i * 4 + k] = rgb[i * 4 + k] * a + 128 * (1 - a); o[i * 4 + 3] = 255; if ((x | y) & 3) continue;
        double dx = ((x + .5) / s - .5) * b.b, dy = ((y + .5) / s - .5) * b.b, X = b.c.x + dx * cos(b.roll) - dy * sin(b.roll), Y = b.c.y + dx * sin(b.roll) + dy * cos(b.roll); if (X < 0 || Y < 0 || X >= frame.width || Y >= frame.height) continue; float l[3]; if (a < .05) { lab(rgb + i * 4, l); for (int k = 0; k < 3; k++) bg[k] += l[k]; nb++; } else if (a > .9) { lab(rgb + i * 4, l); for (int k = 0; k < 3; k++) fg[k] += l[k]; nf++; } }
    f[@"bg"] = @[R(nb ? bg[0] / nb : 0, 1), R(nb ? bg[1] / nb : 0, 1), R(nb ? bg[2] / nb : 0, 1), R(nb / (s * s / 16.), 2)];
    CGImageRef z = flat(o, s, .86, 299); f[@"fp"] = printOf(z); CGImageRelease(z);
    { 
        int g = 128; CGImageRef q1 = flat(o, s, 1, g); uint8_t *px = calloc(g * g, 4); CGContextRef q = CGBitmapContextCreate(px, g, g, 8, g * 4, srgb(), kCGImageAlphaNoneSkipLast); CGContextDrawImage(q, CGRectMake(0, 0, g, g), q1); CGContextRelease(q); CGImageRelease(q1);
        float *v = malloc(g * g * 4), *w = malloc(g * g * 4), *a = malloc(g * g * 4), *c = malloc(g * g * 4); for (int i = 0; i < g * g; i++) { a[i] = !m || m[(i / g * s / g) * s + i % g * s / g] > .9; v[i] = px[i * 4] * a[i]; } NSMutableArray *tx = [NSMutableArray new];
        P2 e1 = toBox(b, h->p[LE]), e2 = toBox(b, h->p[RE]), no = toBox(b, h->p[NO_]);
        for (int r = 1; r <= 4; r *= 2) { memcpy(w, v, g * g * 4); memcpy(c, a, g * g * 4); blur(w, g, r); blur(c, g, r); double sum = 0; long n = 0; for (int i = 0; i < g * g; i++) if (c[i] > .98) { P2 p = {(i % g + .5) / g, (i / g + .5) / g}; if (hyp(p, e1) < .06 || hyp(p, e2) < .06 || hyp(p, no) < .05 || hypot(p.x - .5, p.y - .5) > .36) continue; sum += fabsf(v[i] - w[i]) / MAX(w[i], 12); n++; } [tx addObject:R(n > 60 ? sum / n * 100 : 0, 2)]; } f[@"tx"] = tx; free(px); free(v); free(w); free(a); free(c); }
    free(o);
    uint8_t th[32 * 32 * 4]; for (int y = 0; y < T; y++) for (int x = 0; x < T; x++) { double v[3] = {0}, a = 0; int n = 0; for (int j = y * s / T; j < MAX((y + 1) * s / T, y * s / T + 1); j++) for (int i = x * s / T; i < MAX((x + 1) * s / T, x * s / T + 1); i++) { double w = m ? m[j * s + i] : 1; for (int k = 0; k < 3; k++) v[k] += rgb[(j * s + i) * 4 + k] * w; a += w; n++; } for (int k = 0; k < 3; k++) th[(y * T + x) * 4 + k] = a > 0 ? v[k] / a : 0; th[(y * T + x) * 4 + 3] = a / n * 255; }
    f[@"th"] = [[NSData dataWithBytes:th length:sizeof th] base64EncodedStringWithOptions:0];
    NSMutableArray *ey = [NSMutableArray new]; for (int i = LE; i <= RE; i++) { if (h->c[i] < .4) { [ey addObject:@""]; continue; } P2 c = toBox(b, h->p[i]); double r = .085 * h->size / b.b; uint8_t pt[14 * 14 * 3]; for (int y = 0; y < 14; y++) for (int x = 0; x < 14; x++) { int X = lim((c.x + ((x + .5) / 14 - .5) * 2 * r) * s, 0, s - 1), Y = lim((c.y + ((y + .5) / 14 - .5) * 2 * r) * s, 0, s - 1); memcpy(pt + (y * 14 + x) * 3, rgb + (Y * s + X) * 4, 3); } [ey addObject:[[NSData dataWithBytes:pt length:sizeof pt] base64EncodedStringWithOptions:0]]; } f[@"eye"] = ey;
}

#pragma mark 一段画面

static void whole(CIContext *cx, CIImage *c, NSString *path) {
    double k = MIN(1, 1280 / MAX(c.extent.size.width, c.extent.size.height)); if (k < 1) c = [c imageByApplyingTransform:CGAffineTransformMakeScale(k, k) highQualityDownsample:YES];
    CGImageRef g = [cx createCGImage:c fromRect:CGRectMake(0, 0, floor(c.extent.size.width + .01), floor(c.extent.size.height + .01)) format:kCIFormatRGBA8 colorSpace:srgb()]; save(g, path, NO, .84); CGImageRelease(g);
}
static BOOL inside(const Head *h, NSArray *a) { return h->mid.x > [a[0] doubleValue] && h->mid.x < [a[2] doubleValue] && h->mid.y > [a[1] doubleValue] && h->mid.y < [a[3] doubleValue]; }


static NSArray *segment(CIContext *cx, NSString *out, BOOL split, int seg, NSArray<CIImage *> *pics, NSArray<Shot *> *shots, CIImage *big, double bigk, NSMutableArray *apartOut) {
    BOOL still = big != nil; int N = (int)pics.count; NSMutableData *hd = [NSMutableData new]; CGSize sz = pics[0].extent.size; CGRect fullr = CGRectMake(0, 0, sz.width, sz.height);
    int order[N]; order[0] = N / 2; int oc = 1; if (N > 1) order[oc++] = 0; if (N > 2) order[oc++] = N - 1; for (int i = 1; i < N - 1; i++) if (i != N / 2) order[oc++] = i;
    BOOL pets = still, folk = still; double got = 0;                                                      
    for (int z = 0; z < N; z++) @autoreleasepool {
        int i = order[z]; CIImage *c = pics[i]; NSMutableArray *an = [NSMutableArray new]; NSUInteger from = hd.length / sizeof(Head); BOOL edge = z > 0 && z < 3; int what = z == 0 ? ALL : (pets || edge ? POSE : 0) | (folk || edge ? FACE : 0) | (folk || (edge && z == 2) ? BODY : 0); if (!what) continue;
        look(cx, c, fullr, 1.2, what, i, hd, an); Head *h = hd.mutableBytes; NSUInteger to = hd.length / sizeof(Head); int cats = 0; BOOL loose = NO; for (NSUInteger q = from; q < to; q++) cats += h[q].kind == 'c' || h[q].kind == 'd';
        for (NSArray *a in an) { if ([a[4] doubleValue] < .5) continue; pets = YES; BOOL has = NO; for (NSUInteger q = from; q < to; q++) has |= h[q].kind != 'x' && inside(h + q, a); loose |= !has; }   
        if (z == 0 ? loose || from == to || (!cats && !folk && !loose && [an count]) : pets && !cats && got < .45) look(cx, c, fullr, 1.75, z == 0 ? (loose ? POSE : POSE | FACE) : POSE, i, hd, an);                        
        if (still && MAX(sz.width, sz.height) > 1100) for (int lay = 0; lay < 2; lay++) {                         
            double S = lay ? MIN(sz.width, sz.height) / 2 : MIN(sz.width, sz.height); S = MAX(S, MIN(420, MIN(sz.width, sz.height))); int nx = ceil((sz.width - S) / (S * .5)) + 1, ny = ceil((sz.height - S) / (S * .5)) + 1; if (nx * ny > 48 || nx * ny < 2) continue;
            for (int y = 0; y < ny; y++) for (int x = 0; x < nx; x++) @autoreleasepool { look(cx, c, CGRectMake(nx > 1 ? (sz.width - S) * x / (nx - 1) : 0, ny > 1 ? (sz.height - S) * y / (ny - 1) : 0, S, S), 1.2, ALL, i, hd, an); }
        }
        h = hd.mutableBytes; to = hd.length / sizeof(Head); for (NSUInteger q = from; q < to; q++) { if (h[q].kind == 'x') continue; if (h[q].kind == 'p') { folk = YES; continue; } pets = YES; got = MAX(got, h[q].front * h[q].conf); double b = .6; for (NSArray *a in an) if ([a[4] doubleValue] > b && inside(h + q, a)) { b = [a[4] doubleValue]; h[q].kind = [a[5] isEqual:@"Dog"] ? 'd' : 'c'; } }
    }
    { Head *h = hd.mutableBytes; NSUInteger k = hd.length / sizeof(Head), w = 0; for (NSUInteger i = 0; i < k; i++) { BOOL drop = NO;           
        for (NSUInteger j = 0; j < k && !drop; j++) { if (i == j || h[i].fr != h[j].fr || h[i].kind == 'x' || h[j].kind == 'x' || (h[i].kind == 'p') == (h[j].kind == 'p') || hyp(h[i].mid, h[j].mid) > .6 * MAX(h[i].size, h[j].size)) continue; const Head *c = h[i].kind == 'p' ? h + j : h + i; int pts = 0; for (int z = 0; z < KP; z++) pts += c->c[z] > .4; BOOL cat = pts >= 6 && c->conf > .55; drop = (h[i].kind == 'p') == cat; }
        if (drop) { h[i].kind = 'x'; h[i].size = 0; h[i].trk = -2; h[i].conf = 0; for (int z = 0; z < BD; z++) h[i].bc[z] = 0; } } (void)w; }
    Head *H = hd.mutableBytes; int n = (int)(hd.length / sizeof(Head)), trk = 0; double smin = still ? 40 : 30; float top = 1; for (Shot *s in shots) top = MAX(top, s->sharp);
    for (int i = 0; i < n; i++) { Box b = boxOf(H + i, 1); double in = 0; for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { double dx = ((x + .5) / 8 - .5) * .8 * b.b, dy = ((y + .5) / 8 - .5) * .8 * b.b, X = b.c.x + dx * cos(b.roll) - dy * sin(b.roll), Y = b.c.y + dx * sin(b.roll) + dy * cos(b.roll); in += X > 0 && Y > 0 && X < sz.width && Y < sz.height; } in /= 64;
        H[i].q = H[i].size < smin ? 0 : H[i].conf * (.35 + .65 * H[i].front) * (.45 + .55 * ramp(H[i].size / bigk, 40, 200)) * (.3 + .7 * ramp(in, .55, .97)) * (still ? 1 : .6 + .4 * shots[H[i].fr]->sharp / top); }
    
    for (int f = 0; f < N; f++) {
        for (;;) { double best = .75; int A = -1, B = -1; for (int b = 0; b < n; b++) if (H[b].fr == f && H[b].trk == -1) for (int a = 0; a < n; a++) if (H[a].trk >= 0 && (H[a].fr == f - 1 || H[a].fr == f - 2) && (H[a].kind == 'p') == (H[b].kind == 'p')) {
                BOOL used = NO; for (int c = 0; c < n; c++) used |= H[c].trk == H[a].trk && H[c].fr > H[a].fr; if (used) continue; double d = hyp(H[a].mid, H[b].mid) / MAX(H[a].size, H[b].size) + fabs(log(H[a].size / H[b].size)) * .6 + (H[a].fr == f - 2 ? .1 : 0); if (d < best) { best = d; A = a; B = b; } }
            if (A < 0) break; H[B].trk = H[A].trk; }
        for (int b = 0; b < n; b++) if (H[b].fr == f && H[b].trk == -1) H[b].trk = trk++;
    }
    for (int a = 0; a < n; a++) if (H[a].kind == 'd') for (int b = 0; b < n; b++) if (H[b].trk == H[a].trk) H[b].kind = 'd';
    NSMutableSet *co = [NSMutableSet new]; for (int a = 0; a < n; a++) for (int b = a + 1; b < n; b++) if (H[a].fr == H[b].fr && H[a].trk != H[b].trk && H[a].trk >= 0 && H[b].trk >= 0) [co addObject:@[@(seg * 1000 + MIN(H[a].trk, H[b].trk)), @(seg * 1000 + MAX(H[a].trk, H[b].trk))]]; [apartOut addObjectsFromArray:co.allObjects];
    NSMutableArray<NSNumber *> *pick = [NSMutableArray new], *rest = [NSMutableArray new];
    for (int t = 0; t < trk; t++) { int a = -1, b = -1, cnt = 0; for (int i = 0; i < n; i++) if (H[i].trk == t) { cnt++; if (H[i].q > 0 && (a < 0 || H[i].q > H[a].q)) a = i; } if (a < 0 || H[a].q < .045 || H[a].conf < (H[a].kind == 'p' ? .3 : .5) || (!still && N > 2 && cnt == 1 && (H[a].conf < .6 || H[a].q < .12))) continue; [pick addObject:@(a)];
        if (!still) { for (int i = 0; i < n; i++) if (H[i].trk == t && i != a && H[i].q > H[a].q * .45 && fabs(shots[H[i].fr]->t - shots[H[a].fr]->t) > (split ? 1.0 : 2.0) && (b < 0 || H[i].q > H[b].q)) b = i; if (b >= 0) [rest addObject:@(b)]; } }
    NSComparator byq = ^(NSNumber *a, NSNumber *b) { double x = H[a.intValue].q, y = H[b.intValue].q; return x > y ? NSOrderedAscending : x < y ? NSOrderedDescending : NSOrderedSame; };
    [pick sortUsingComparator:byq]; [rest sortUsingComparator:byq]; NSUInteger cap = still ? 24 : 6; [pick addObjectsFromArray:rest]; if (pick.count > cap) [pick removeObjectsInRange:NSMakeRange(cap, pick.count - cap)];
    NSMutableArray *faces = [NSMutableArray new]; NSMutableSet *full = [NSMutableSet new]; int no = 0;
    for (NSNumber *z in pick) @autoreleasepool {
        Head h = H[z.intValue]; const Head *me = H + z.intValue; Box b = boxOf(&h, 1), bb = b; CIImage *c = pics[h.fr], *from = c; Head *peers = H; NSMutableData *scaled = nil; double cH = sz.height;
        if (bigk < 1) { from = big; cH = big.extent.size.height; double k = 1 / bigk; bb.c.x *= k; bb.c.y *= k; bb.b *= k; bb.s = (int)lim(round(bb.b / 2) * 2, 64, 640); scaled = [hd mutableCopy]; peers = scaled.mutableBytes; for (int i = 0; i < n; i++) { peers[i].mid.x *= k; peers[i].mid.y *= k; peers[i].size *= k; for (int j = 0; j < KP; j++) { peers[i].p[j].x *= k; peers[i].p[j].y *= k; } for (int j = 0; j < BD; j++) { peers[i].b[j].x *= k; peers[i].b[j].y *= k; } } me = peers + z.intValue; }
        int S = bb.s; CGAffineTransform tf = intoBox(bb, cH, S);
        CIImage *soft = [[from imageByClampingToExtent] imageByApplyingGaussianBlurWithSigma:bb.b * .16];     
        uint8_t *rgb = malloc(S * S * 4), *bed = NULL; grab(cx, [[from imageByClampingToExtent] imageByApplyingTransform:tf highQualityDownsample:YES], S, rgb);
        for (int y = 0; y < S; y++) for (int x = 0; x < S; x++) { double dx = ((x + .5) / S - .5) * bb.b, dy = ((y + .5) / S - .5) * bb.b, X = bb.c.x + dx * cos(bb.roll) - dy * sin(bb.roll), Y = bb.c.y + dx * sin(bb.roll) + dy * cos(bb.roll), e = ramp(MIN(MIN(X, from.extent.size.width - X), MIN(Y, cH - Y)), bb.b * .004, bb.b * .05); if (e >= 1) continue;
            if (!bed) { bed = malloc(S * S * 4); grab(cx, [soft imageByApplyingTransform:tf], S, bed); } e = e * e * (3 - 2 * e); for (int q = 0; q < 3; q++) rgb[(y * S + x) * 4 + q] = rgb[(y * S + x) * 4 + q] * e + bed[(y * S + x) * 4 + q] * (1 - e); } free(bed);
        double near = 0; float *m = matte(cx, from, bb, S, me, peers, n, &near); if (m) { double sum = 0; for (int i = 0; i < S * S; i++) sum += m[i]; if (sum < S * S * .05) { free(m); m = NULL; } }
        NSString *nm = [NSString stringWithFormat:@"f_%d_%d", seg, no]; CGDataProviderRef pv = CGDataProviderCreateWithData(NULL, rgb, S * S * 4, NULL); CGImageRef gi = CGImageCreate(S, S, 8, 32, S * 4, srgb(), kCGImageAlphaNoneSkipLast, pv, NULL, YES, kCGRenderingIntentDefault); save(gi, [out stringByAppendingPathComponent:[nm stringByAppendingString:@".jpg"]], NO, .9); CGImageRelease(gi); CGDataProviderRelease(pv);
        NSMutableDictionary *f = [@{@"n": @(no), @"t": still ? @0 : R(shots[h.fr]->t, 3), @"trk": @(seg * 1000 + h.trk), @"kind": h.kind == 'p' ? @"person" : h.kind == 'd' ? @"dog" : @"cat", @"img": [nm stringByAppendingString:@".jpg"], @"px": @(S), @"conf": R(h.conf, 3), @"front": R(h.front, 3), @"roll": R(h.roll, 3), @"near": R(near, 2), @"size": R(h.size / sz.height, 4)} mutableCopy];
        f[@"box"] = @[R((b.c.x - b.b / 2) / sz.width, 4), R((b.c.y - b.b / 2) / sz.height, 4), R(b.b / sz.width, 4), R(b.b / sz.height, 4)]; NSMutableArray *kp = [NSMutableArray new]; for (int i = 0; i < KP; i++) { P2 q = toBox(bb, me->p[i]); [kp addObject:@[R(q.x, 3), R(q.y, 3), R(me->c[i], 2)]]; } f[@"kp"] = kp;
        if (m) { CGImageRef cut = cutout(rgb, m, S); save(cut, [out stringByAppendingPathComponent:[nm stringByAppendingString:@".png"]], YES, 1); CGImageRelease(cut); f[@"cut"] = [nm stringByAppendingString:@".png"]; }
        measure(cx, f, rgb, m, S, bb, me, from.extent.size); f[@"q"] = R(h.q * (1 - .35 * near), 4); NSString *fk = [NSString stringWithFormat:@"p_%d_%d.jpg", seg, h.fr]; if (![full containsObject:fk]) { whole(cx, c, [out stringByAppendingPathComponent:fk]); [full addObject:fk]; } f[@"full"] = fk; no++; free(rgb); if (m) free(m); [faces addObject:f];
    }
    return faces;
}

#pragma mark 一件活

static NSMutableArray *contexts; static dispatch_semaphore_t desks; static dispatch_queue_t crew;
static void withContext(void (^go)(CIContext *)) { CIContext *cx; @synchronized(contexts) { cx = contexts.lastObject; [contexts removeLastObject]; } @try { go(cx); } @finally { @synchronized(contexts) { [contexts addObject:cx]; } } }

static NSDictionary *still(NSDictionary *job, CIContext *cx) {
    NSString *out = job[@"out"]; NSDictionary *(^no)(NSString *) = ^(NSString *w) { return @{@"i": job[@"i"], @"ok": @NO, @"why": w}; }; CGImageSourceRef s = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:job[@"src"]], NULL); if (!s) return no(@"Can't open");
    CGImageRef g = CGImageSourceCreateThumbnailAtIndex(s, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceCreateThumbnailFromImageAlways: @YES, (id)kCGImageSourceCreateThumbnailWithTransform: @YES, (id)kCGImageSourceThumbnailMaxPixelSize: @8192}); CFRelease(s); if (!g) return no(@"Unsupported image");
    CIImage *big = [CIImage imageWithCGImage:g]; CGImageRelease(g); CGSize z = big.extent.size; double k = MIN(1, 2560 / MAX(z.width, z.height)); CIImage *pic = k < 1 ? [big imageByApplyingTransform:CGAffineTransformMakeScale(k, k) highQualityDownsample:YES] : big;
    CGImageRef flat = [cx createCGImage:pic fromRect:CGRectMake(0, 0, floor(z.width * k + .01), floor(z.height * k + .01)) format:kCIFormatRGBA8 colorSpace:srgb()]; if (!flat) return no(@"Unsupported image"); pic = [CIImage imageWithCGImage:flat]; CGImageRelease(flat);
    Shot *one = [Shot new]; one->sharp = 1; NSMutableArray *ap = [NSMutableArray new]; NSArray *f = segment(cx, out, NO, 0, @[pic], @[one], big, k, ap); if (!f.count) whole(cx, pic, [out stringByAppendingPathComponent:@"p_0_0.jpg"]);
    say(@{@"i": job[@"i"], @"seg": @0, @"a": @0, @"b": @0, @"faces": f, @"apart": ap, @"mid": @"p_0_0.jpg"}); return @{@"i": job[@"i"], @"ok": @YES, @"dur": @0, @"fps": @0, @"w": @(z.width), @"h": @(z.height), @"segs": @1, @"still": @YES};
}

static NSDictionary *clip(NSDictionary *job) {
    NSString *out = job[@"out"]; BOOL split = [job[@"split"] boolValue]; dispatch_group_t g = dispatch_group_create();
    Film *f = readFilm(job[@"src"], NO, ^(int seg, BOOL end, NSArray<Shot *> *shots, Shot *first, Shot *last) {
        dispatch_semaphore_wait(desks, DISPATCH_TIME_FOREVER);                       
        dispatch_group_async(g, crew, ^{ @autoreleasepool { @try { withContext(^(CIContext *cx) {
            CIImage *(^pic)(Shot *) = ^(Shot *s) { return upright([CIImage imageWithCVPixelBuffer:s->px], s->turn); }; NSMutableArray *pics = [NSMutableArray new], *ap = [NSMutableArray new]; for (Shot *s in shots) [pics addObject:pic(s)]; NSArray *faces = @[]; if (@available(macOS 14.0, *)) faces = segment(cx, out, split, seg, pics, shots, nil, 1, ap); NSMutableDictionary *d = [@{@"i": job[@"i"], @"seg": @(seg), @"a": R(first->t, 3), @"b": R(last->t, 3), @"faces": faces, @"apart": ap} mutableCopy];
            NSDictionary *(^end_)(Shot *, NSString *) = ^(Shot *s, NSString *k) { CIImage *c = pic(s); NSString *nm = [NSString stringWithFormat:@"%@_%d.jpg", k, seg]; whole(cx, c, [out stringByAppendingPathComponent:nm]); return @{@"t": R(s->t, 3), @"img": nm, @"bg": sceneOf(cx, c)}; };
            if (split || seg == 0) d[@"first"] = end_(first, @"a"); if (split || end) d[@"last"] = end_(last, @"z");
            if (!faces.count) { Shot *m = shots[shots.count / 2]; NSString *mn = [NSString stringWithFormat:@"p_%d_m.jpg", seg]; whole(cx, pic(m), [out stringByAppendingPathComponent:mn]); d[@"mid"] = mn; d[@"midt"] = R(m->t, 3); } say(d);
        }); } @catch (NSException *e) { say(@{@"i": job[@"i"], @"seg": @(seg), @"why": e.name}); } } dispatch_semaphore_signal(desks); });
    });
    dispatch_group_wait(g, DISPATCH_TIME_FOREVER); if (!f->frames) return @{@"i": job[@"i"], @"ok": @NO, @"why": f->why ?: @"Could not decode video"};
    NSMutableDictionary *r = [@{@"i": job[@"i"], @"ok": @YES, @"dur": R(f->dur, 3), @"fps": R(f->fps, 3), @"frames": @(f->frames), @"w": @(f->w), @"h": @(f->h), @"segs": @(f->segs)} mutableCopy]; if (f->why) r[@"why"] = f->why; return r;
}

static NSDictionary *cuts(NSDictionary *job) {
    Film *f = readFilm(job[@"src"], YES, ^(int seg, BOOL end, NSArray<Shot *> *shots, Shot *first, Shot *last) { say(@{@"i": job[@"i"], @"seg": @(seg), @"a": R(first->t, 3), @"b": R(last->t, 3)}); });
    if (!f->frames) return @{@"i": job[@"i"], @"ok": @NO, @"why": f->why ?: @"Could not decode video"};
    return @{@"i": job[@"i"], @"ok": @YES, @"dur": R(f->dur, 3), @"fps": R(f->fps, 3), @"segs": @(f->segs)};
}


#import <CoreText/CoreText.h>
static int sheet(NSString *spec, NSString *to) {
    NSDictionary *d = [NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:spec] ?: NSData.data options:0 error:nil]; if (![d isKindOfClass:NSDictionary.class]) return 1; int W = [d[@"w"] intValue], H = [d[@"h"] intValue]; if (W < 1 || H < 1 || W > 16000 || H > 30000) return 1;
    CGContextRef g = CGBitmapContextCreate(NULL, W, H, 8, 0, srgb(), kCGImageAlphaNoneSkipLast); CGContextSetInterpolationQuality(g, kCGInterpolationHigh); CGContextSetRGBFillColor(g, .11, .105, .10, 1); CGContextFillRect(g, CGRectMake(0, 0, W, H));
    void (^ink)(NSArray *) = ^(NSArray *k) { CGContextSetRGBFillColor(g, [k[0] doubleValue], [k[1] doubleValue], [k[2] doubleValue], 1); };
    for (NSDictionary *b in d[@"boxes"]) { ink(b[@"c"]); CGContextFillRect(g, CGRectMake([b[@"x"] doubleValue], H - [b[@"y"] doubleValue] - [b[@"h"] doubleValue], [b[@"w"] doubleValue], [b[@"h"] doubleValue])); }
    for (NSDictionary *p in d[@"pics"]) @autoreleasepool { CGImageSourceRef s = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:p[@"f"]], NULL); if (!s) continue; CGImageRef i = CGImageSourceCreateImageAtIndex(s, 0, NULL); CFRelease(s); if (!i) continue; CGContextDrawImage(g, CGRectMake([p[@"x"] doubleValue], H - [p[@"y"] doubleValue] - [p[@"h"] doubleValue], [p[@"w"] doubleValue], [p[@"h"] doubleValue]), i); CGImageRelease(i); }
    for (NSDictionary *t in d[@"texts"]) @autoreleasepool { CTFontRef f = CTFontCreateWithName(CFSTR("PingFang SC"), [t[@"s"] doubleValue], NULL); NSArray *k = t[@"c"]; CGColorRef co = CGColorCreateSRGB([k[0] doubleValue], [k[1] doubleValue], [k[2] doubleValue], 1); NSAttributedString *a = [[NSAttributedString alloc] initWithString:t[@"t"] attributes:@{(id)kCTFontAttributeName: (__bridge id)f, (id)kCTForegroundColorAttributeName: (__bridge id)co}]; CTLineRef l = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)a); CGContextSetTextPosition(g, [t[@"x"] doubleValue], H - [t[@"y"] doubleValue] - [t[@"s"] doubleValue]); CTLineDraw(l, g); CFRelease(l); CFRelease(f); CGColorRelease(co); }
    CGImageRef i = CGBitmapContextCreateImage(g); save(i, to, NO, .86); CGImageRelease(i); CGContextRelease(g); return 0;
}

int main(int c, char **v) {
    @autoreleasepool {
        if (c == 4 && !strcmp(v[1], "--sheet")) return sheet(@(v[2]), @(v[3]));
        BOOL can = NO; if (@available(macOS 14.0, *)) can = YES; int j = 3; for (int i = 1; i < c; i++) { if (!strcmp(v[i], "--level")) { printf("%s %s\n", can ? "face" : "frame", SRC_ID); return 0; } if (!strcmp(v[i], "-j") && i + 1 < c) j = lim(atoi(v[++i]), 1, 6); }
        contexts = [NSMutableArray new]; for (int i = 0; i < j * 2; i++) [contexts addObject:[CIContext contextWithOptions:@{kCIContextCacheIntermediates: @NO}]]; desks = dispatch_semaphore_create(j); crew = dispatch_queue_create("lineup.crew", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_CONCURRENT, QOS_CLASS_USER_INITIATED, 0));
        dispatch_queue_t desk = dispatch_queue_create("lineup.read", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_CONCURRENT, QOS_CLASS_USER_INITIATED, 0)); dispatch_semaphore_t readers = dispatch_semaphore_create(MAX(1, j - 1)); dispatch_group_t g = dispatch_group_create(); char *line = NULL; size_t cap = 0; ssize_t got;
        while ((got = getline(&line, &cap, stdin)) > 0) @autoreleasepool {
            NSDictionary *job = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:got] options:0 error:nil]; if (![job isKindOfClass:NSDictionary.class] || !job[@"src"] || !(job[@"out"] || [job[@"kind"] isEqual:@"cuts"])) continue; dispatch_semaphore_wait(readers, DISPATCH_TIME_FOREVER);
            dispatch_group_async(g, desk, ^{ @autoreleasepool { double t0 = CFAbsoluteTimeGetCurrent(); say(@{@"i": job[@"i"], @"begin": @YES}); if (job[@"out"]) [NSFileManager.defaultManager createDirectoryAtPath:job[@"out"] withIntermediateDirectories:YES attributes:nil error:nil]; __block NSDictionary *r = nil;
                @try { if ([job[@"kind"] isEqual:@"still"]) withContext(^(CIContext *cx) { r = still(job, cx); }); else if ([job[@"kind"] isEqual:@"cuts"]) r = cuts(job); else r = clip(job); } @catch (NSException *e) { r = @{@"i": job[@"i"], @"ok": @NO, @"why": e.name}; } NSMutableDictionary *q = [r mutableCopy]; q[@"end"] = @YES; q[@"ms"] = @((int)((CFAbsoluteTimeGetCurrent() - t0) * 1000)); say(q); } dispatch_semaphore_signal(readers); });
        }
        dispatch_group_wait(g, DISPATCH_TIME_FOREVER); free(line);
    }
    return 0;
}

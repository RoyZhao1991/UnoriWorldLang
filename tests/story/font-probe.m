// macOS only. Run via font-probe.mjs. The view is never presented to the user.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// A hidden test window supplies the requested scale to WebKit without
// changing any display settings. JS also verifies the observed DPR.
static CGFloat scale;
@interface TestWindow : NSWindow
@end
@implementation TestWindow
- (CGFloat)backingScaleFactor { return scale; }
@end

@interface Probe : NSObject <WKNavigationDelegate>
@property(copy) NSString *script, *png;
@end
@implementation Probe
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    [view callAsyncJavaScript:self.script arguments:@{} inFrame:nil
               inContentWorld:WKContentWorld.pageWorld
            completionHandler:^(id value, NSError *error) {
        if (error) { NSLog(@"%@", error); exit(1); }
        WKSnapshotConfiguration *options = [WKSnapshotConfiguration new];
        options.afterScreenUpdates = NO;
        [view takeSnapshotWithConfiguration:options completionHandler:^(NSImage *image, NSError *err) {
            if (err) { NSLog(@"%@", err); exit(1); }
            NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithData:image.TIFFRepresentation];
            NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            if (![png writeToFile:self.png atomically:YES]) exit(1);
            puts([value UTF8String]);
            exit(0);
        }];
    }];
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    NSLog(@"%@", error);
    exit(1);
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 6) return 2;
        scale = atoi(argv[4]);
        [NSApplication.sharedApplication setActivationPolicy:NSApplicationActivationPolicyProhibited];
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        if (@available(macOS 14.0, *)) config.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
        NSRect frame = NSMakeRect(0, 0, atoi(argv[2]), atoi(argv[3]));
        __attribute__((objc_precise_lifetime)) WKWebView *view = [[WKWebView alloc] initWithFrame:frame configuration:config];
        __attribute__((objc_precise_lifetime)) Probe *probe = [Probe new];
        probe.png = @(argv[5]);
        probe.script = [[NSString alloc] initWithData:NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
                                             encoding:NSUTF8StringEncoding];
        __attribute__((objc_precise_lifetime)) TestWindow *window = [[TestWindow alloc] initWithContentRect:frame styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:YES];
        window.contentView = view;
        [view viewDidChangeBackingProperties];
        view.navigationDelegate = probe;
        NSURL *url = [NSURL fileURLWithPath:@(argv[1])];
        [view loadFileURL:url allowingReadAccessToURL:url];
        [NSApp run];
    }
}

/* Ho Cau Phi Ho+ — Native iOS ARM64 Objective-C WKWebView App
 * - Loads https://hocauphiho.app/ fullscreen with native landscape + portrait rotation
 * - Injects bundled content.js at WKUserScriptInjectionTimeAtDocumentStart (all frames;
 *   content.js self-guards hostname + #khung-xoay outer wrapper)
 * - Full Google Sign-In popup WKWebView support + JS dialogs + idleTimerDisabled for AFK
 * - Zero macOS Xcode dependency: cross-compiles cleanly on ubuntu-latest via clang + ld64.lld
 */

#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

static NSString *const kGameHomeURL = @"https://hocauphiho.app/";
static NSString *const kSafariUA =
    @"Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) "
    @"AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";

/* ============================================================================
 * Modal Popup Controller (Google OAuth / _blank windows keeping window.opener)
 * ============================================================================ */
@interface PHPopupViewController : UIViewController <WKUIDelegate, WKNavigationDelegate>
@property (nonatomic, strong, readonly) WKWebView *popupWebView;
- (instancetype)initWithConfiguration:(WKWebViewConfiguration *)configuration;
@end

@implementation PHPopupViewController {
    UIView *_topBar;
    UIButton *_closeBtn;
    UILabel *_titleLbl;
}

- (instancetype)initWithConfiguration:(WKWebViewConfiguration *)configuration {
    self = [super initWithNibName:nil bundle:nil];
    if (self) {
        self.modalPresentationStyle = UIModalPresentationFullScreen;
        _popupWebView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:configuration];
        _popupWebView.UIDelegate = self;
        _popupWebView.navigationDelegate = self;
        _popupWebView.customUserAgent = kSafariUA;
    }
    return self;
}

- (BOOL)prefersStatusBarHidden { return NO; }

- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
    return UIInterfaceOrientationMaskAllButUpsideDown;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:11.0/255.0 green:32.0/255.0 blue:38.0/255.0 alpha:1.0];

    _topBar = [[UIView alloc] initWithFrame:CGRectZero];
    _topBar.backgroundColor = [UIColor colorWithRed:14.0/255.0 green:38.0/255.0 blue:46.0/255.0 alpha:1.0];
    [self.view addSubview:_topBar];

    _closeBtn = [UIButton buttonWithType:UIButtonTypeSystem];
    [_closeBtn setTitle:@"✕ Đóng" forState:UIControlStateNormal];
    [_closeBtn setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    _closeBtn.titleLabel.font = [UIFont boldSystemFontOfSize:14];
    [_closeBtn addTarget:self action:@selector(onTapClose) forControlEvents:UIControlEventTouchUpInside];
    [_topBar addSubview:_closeBtn];

    _titleLbl = [[UILabel alloc] initWithFrame:CGRectZero];
    _titleLbl.text = @"Đăng nhập / Liên kết";
    _titleLbl.textColor = [UIColor colorWithWhite:0.86 alpha:1.0];
    _titleLbl.font = [UIFont systemFontOfSize:13 weight:UIFontWeightMedium];
    _titleLbl.textAlignment = NSTextAlignmentCenter;
    [_topBar addSubview:_titleLbl];

    [self.view addSubview:_popupWebView];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    UIEdgeInsets sa = self.view.safeAreaInsets;
    CGFloat w = self.view.bounds.size.width;
    CGFloat h = self.view.bounds.size.height;
    CGFloat barH = 42.0 + sa.top;
    _topBar.frame = CGRectMake(0, 0, w, barH);
    _closeBtn.frame = CGRectMake(MAX(10.0, sa.left + 8.0), sa.top + 4.0, 76.0, 34.0);
    _titleLbl.frame = CGRectMake(92.0, sa.top + 4.0, MAX(0.0, w - 184.0), 34.0);
    _popupWebView.frame = CGRectMake(0, barH, w, MAX(0.0, h - barH));
}

- (void)onTapClose {
    [self dismissViewControllerAnimated:YES completion:nil];
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    (void)navigation;
    NSString *host = webView.URL.host;
    if (host.length) _titleLbl.text = host;
}

- (void)webViewDidClose:(WKWebView *)webView {
    (void)webView;
    [self dismissViewControllerAnimated:YES completion:nil];
}

@end

/* ============================================================================
 * Main Game ViewController — Fullscreen WKWebView + DocumentStart Helper
 * ============================================================================ */
@interface PHWebViewController : UIViewController <WKNavigationDelegate, WKUIDelegate>
@end

@implementation PHWebViewController {
    WKWebView *_webView;
    UIView *_extBar;
}

- (BOOL)prefersStatusBarHidden { return YES; }

- (BOOL)prefersHomeIndicatorAutoHidden { return YES; }

- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
    return UIInterfaceOrientationMaskAllButUpsideDown;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    UIColor *gameBg = [UIColor colorWithRed:11.0/255.0 green:32.0/255.0 blue:38.0/255.0 alpha:1.0];
    self.view.backgroundColor = gameBg;

    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.allowsInlineMediaPlayback = YES;
    cfg.allowsPictureInPictureMediaPlayback = YES;
    cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    cfg.websiteDataStore = [WKWebsiteDataStore defaultDataStore];
    cfg.preferences.javaScriptCanOpenWindowsAutomatically = YES;

    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    NSString *jsPath = [[NSBundle mainBundle] pathForResource:@"content" ofType:@"js"];
    if (jsPath.length) {
        NSString *jsCode = [NSString stringWithContentsOfFile:jsPath encoding:NSUTF8StringEncoding error:nil];
        if (jsCode.length) {
            /* Inject at documentStart in all frames so Object.prototype traps capture
               game objects before b/game.js runs (including inside #khung-xoay if enabled).
               content.js self-guards hostname and skips non-hocauphiho frames. */
            WKUserScript *script = [[WKUserScript alloc] initWithSource:jsCode
                                                          injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                                       forMainFrameOnly:NO];
            [ucc addUserScript:script];
        }
    }
    cfg.userContentController = ucc;

    _webView = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:cfg];
    _webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _webView.navigationDelegate = self;
    _webView.UIDelegate = self;
    _webView.opaque = YES;
    _webView.backgroundColor = gameBg;
    _webView.scrollView.backgroundColor = gameBg;
    _webView.scrollView.bounces = NO;
    _webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    _webView.customUserAgent = kSafariUA;
    [self.view addSubview:_webView];

    /* Floating mini bar shown ONLY when navigated off hocauphiho.app */
    _extBar = [[UIView alloc] initWithFrame:CGRectMake(12, 16, 168, 34)];
    _extBar.backgroundColor = [UIColor colorWithRed:16.0/255.0 green:45.0/255.0 blue:49.0/255.0 alpha:0.95];
    _extBar.layer.cornerRadius = 17.0;
    _extBar.layer.borderWidth = 1.0;
    _extBar.layer.borderColor = [UIColor colorWithRed:95.0/255.0 green:196.0/255.0 blue:106.0/255.0 alpha:0.6].CGColor;
    _extBar.hidden = YES;

    UIButton *bHome = [UIButton buttonWithType:UIButtonTypeSystem];
    bHome.frame = CGRectMake(6, 2, 92, 30);
    [bHome setTitle:@"◀ Về game" forState:UIControlStateNormal];
    [bHome setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    bHome.titleLabel.font = [UIFont boldSystemFontOfSize:12];
    [bHome addTarget:self action:@selector(onTapHome) forControlEvents:UIControlEventTouchUpInside];
    [_extBar addSubview:bHome];

    UIButton *bRel = [UIButton buttonWithType:UIButtonTypeSystem];
    bRel.frame = CGRectMake(100, 2, 62, 30);
    [bRel setTitle:@"↻ Tải" forState:UIControlStateNormal];
    [bRel setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    bRel.titleLabel.font = [UIFont boldSystemFontOfSize:12];
    [bRel addTarget:self action:@selector(onTapReload) forControlEvents:UIControlEventTouchUpInside];
    [_extBar addSubview:bRel];

    [self.view addSubview:_extBar];

    NSURL *url = [NSURL URLWithString:kGameHomeURL];
    if (url) {
        [_webView loadRequest:[NSURLRequest requestWithURL:url]];
    }
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    UIEdgeInsets sa = self.view.safeAreaInsets;
    _extBar.frame = CGRectMake(MAX(12.0, sa.left + 8.0), MAX(12.0, sa.top + 8.0), 168.0, 34.0);
}

- (void)onTapHome {
    NSURL *url = [NSURL URLWithString:kGameHomeURL];
    if (url) [_webView loadRequest:[NSURLRequest requestWithURL:url]];
}

- (void)onTapReload {
    [_webView reload];
}

- (BOOL)isGameHost:(NSString *)host {
    if (!host.length) return YES;
    NSString *h = host.lowercaseString;
    return [h isEqualToString:@"hocauphiho.app"] || [h hasSuffix:@".hocauphiho.app"];
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    (void)navigation;
    _extBar.hidden = [self isGameHost:webView.URL.host];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    [webView reload];
}

- (void)webView:(WKWebView *)webView
    decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction
                    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    (void)webView;
    NSURL *u = navigationAction.request.URL;
    NSString *sc = u.scheme.lowercaseString ?: @"";
    if (u && ![sc isEqualToString:@"http"] && ![sc isEqualToString:@"https"] &&
        ![sc isEqualToString:@"about"] && ![sc isEqualToString:@"blob"] && ![sc isEqualToString:@"data"]) {
        decisionHandler(WKNavigationActionPolicyCancel);
        return;
    }
    if (navigationAction.targetFrame && navigationAction.targetFrame.isMainFrame) {
        _extBar.hidden = [self isGameHost:u.host];
    }
    decisionHandler(WKNavigationActionPolicyAllow);
}

- (WKWebView *)webView:(WKWebView *)webView
    createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
               forNavigationAction:(WKNavigationAction *)navigationAction
                    windowFeatures:(WKWindowFeatures *)windowFeatures {
    (void)webView;
    (void)navigationAction;
    (void)windowFeatures;
    PHPopupViewController *popupVC = [[PHPopupViewController alloc] initWithConfiguration:configuration];
    [self presentViewController:popupVC animated:YES completion:nil];
    return popupVC.popupWebView;
}

- (void)webView:(WKWebView *)webView
    runJavaScriptAlertPanelWithMessage:(NSString *)message
                      initiatedByFrame:(WKFrameInfo *)frame
                     completionHandler:(void (^)(void))completionHandler {
    (void)webView;
    (void)frame;
    UIAlertController *ac = [UIAlertController alertControllerWithTitle:@"Hồ Câu Phi Hổ+"
                                                                message:message
                                                         preferredStyle:UIAlertControllerStyleAlert];
    [ac addAction:[UIAlertAction actionWithTitle:@"OK"
                                           style:UIAlertActionStyleDefault
                                         handler:^(UIAlertAction *a) {
        (void)a;
        completionHandler();
    }]];
    [self presentViewController:ac animated:YES completion:nil];
}

- (void)webView:(WKWebView *)webView
    runJavaScriptConfirmPanelWithMessage:(NSString *)message
                        initiatedByFrame:(WKFrameInfo *)frame
                       completionHandler:(void (^)(BOOL))completionHandler {
    (void)webView;
    (void)frame;
    UIAlertController *ac = [UIAlertController alertControllerWithTitle:@"Hồ Câu Phi Hổ+"
                                                                message:message
                                                         preferredStyle:UIAlertControllerStyleAlert];
    [ac addAction:[UIAlertAction actionWithTitle:@"Hủy"
                                           style:UIAlertActionStyleCancel
                                         handler:^(UIAlertAction *a) {
        (void)a;
        completionHandler(NO);
    }]];
    [ac addAction:[UIAlertAction actionWithTitle:@"OK"
                                           style:UIAlertActionStyleDefault
                                         handler:^(UIAlertAction *a) {
        (void)a;
        completionHandler(YES);
    }]];
    [self presentViewController:ac animated:YES completion:nil];
}

- (void)webView:(WKWebView *)webView
    runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
                              defaultText:(NSString *)defaultText
                         initiatedByFrame:(WKFrameInfo *)frame
                        completionHandler:(void (^)(NSString * _Nullable))completionHandler {
    (void)webView;
    (void)frame;
    UIAlertController *ac = [UIAlertController alertControllerWithTitle:@"Hồ Câu Phi Hổ+"
                                                                message:prompt
                                                         preferredStyle:UIAlertControllerStyleAlert];
    [ac addTextFieldWithConfigurationHandler:^(UITextField *tf) {
        tf.text = defaultText ?: @"";
        tf.autocapitalizationType = UITextAutocapitalizationTypeNone;
        tf.autocorrectionType = UITextAutocorrectionTypeNo;
    }];
    [ac addAction:[UIAlertAction actionWithTitle:@"Hủy"
                                           style:UIAlertActionStyleCancel
                                         handler:^(UIAlertAction *a) {
        (void)a;
        completionHandler(nil);
    }]];
    [ac addAction:[UIAlertAction actionWithTitle:@"OK"
                                           style:UIAlertActionStyleDefault
                                         handler:^(UIAlertAction *a) {
        (void)a;
        completionHandler(ac.textFields.firstObject.text ?: @"");
    }]];
    [self presentViewController:ac animated:YES completion:nil];
}

@end

/* ============================================================================
 * AppDelegate & Entry Point
 * ============================================================================ */
@interface PHAppDelegate : UIResponder <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation PHAppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    (void)launchOptions;
    application.idleTimerDisabled = YES;
    self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];
    self.window.rootViewController = [[PHWebViewController alloc] init];
    [self.window makeKeyAndVisible];
    return YES;
}

@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([PHAppDelegate class]));
    }
}

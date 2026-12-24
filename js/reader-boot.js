/**
 * 独立阅读器窗口（reader.html）的启动胶水：
 *  - 解析 URL 参数里的 bookId/offset（或等待主界面通过 reader:open 指定书籍）
 *  - 把 preload 的 reader 服务接到 MoyuReader 模块上
 *  - 阅读视图关闭（ESC）时请求主界面关闭本窗口
 */
(function () {
  'use strict';

  var svc = window.services;
  var R = window.MoyuReader;
  var boot = document.getElementById('readerBoot');

  if (!svc || !svc.reader || !R) {
    if (boot) {
      boot.classList.remove('hide');
      boot.textContent = '阅读器初始化失败：缺少运行环境';
    }
    return;
  }

  function parseQuery() {
    var q = new URLSearchParams(location.search);
    var bookId = q.get('bookId') || '';
    var off = q.has('offset') ? Number(q.get('offset')) : null;
    return { bookId: bookId, offset: (off !== null && isFinite(off)) ? off : null };
  }

  R.onClose(function () {
    // 请求主界面关闭本窗口；若 250ms 内窗口还在则尝试自行关闭兜底
    try { svc.reader.requestClose(); } catch (e) { /* ignore */ }
    setTimeout(function () {
      try { window.close(); } catch (e) { /* ignore */ }
    }, 250);
  });

  svc.reader.onCommand(function (payload) {
    R.handleCommand(payload);
  });

  svc.reader.onOpen(function (req) {
    if (!req || !req.bookId) return;
    var opts = {};
    if (typeof req.offset === 'number') opts.offset = req.offset;
    R.open(req.bookId, opts);
  });

  var init = parseQuery();
  if (init.bookId) {
    R.open(init.bookId, typeof init.offset === 'number' ? { offset: init.offset } : {});
  } else if (boot) {
    boot.classList.remove('hide');
    boot.textContent = '正在等待书籍…';
  }
})();

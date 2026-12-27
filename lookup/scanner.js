(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('scanner');
  const video = $('scanVideo');
  const preview = $('scanPreview');
  const status = $('scanStatus');
  const retry = $('scanRetry');
  const file = $('scanFile');

  // Keep the optional reader local. Normal text searches need no decoder download.
  let loading;
  function loadReader() {
    if (window.readEAN13) return Promise.resolve(window.readEAN13);
    if (!loading) loading = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = './decoder.js?v=1';
      const timer = setTimeout(finish, 10000);
      function finish() {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        if (!window.readEAN13) loading = null;
        resolve(window.readEAN13 || null);
      }
      script.onload = script.onerror = finish;
      document.head.append(script);
    });
    return loading;
  }

  function nativeReader() {
    try { return new BarcodeDetector({formats:['ean_13']}); }
    catch { return null; }
  }

  // A stalled native reader must not block the local decoder.
  async function detect(reader, canvas) {
    let timer;
    try {
      return await Promise.race([
        reader.detect(canvas),
        new Promise((_,reject) => { timer = setTimeout(reject, 1500); })
      ]);
    } finally { clearTimeout(timer); }
  }

  function valid(code) {
    if (!/^\d{13}$/.test(code)) return false;
    let sum = 0;
    for (let i = 0; i < 13; ++i) sum += Number(code[i]) * (i % 2 ? 3 : 1);
    return sum % 10 === 0;
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function cameraMessage(error) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'SecurityError': return '未获得相机权限。请在浏览器的网站设置中允许使用相机，或从相册选取条码照片。';
      case 'NotFoundError':
      case 'OverconstrainedError': return '没有找到可用的摄像头，请从相册选择条码照片。';
      case 'NotReadableError':
      case 'AbortError': return '相机可能正在被其他应用占用，请关闭后重试。';
      default: return '无法启动相机，请重试或选择一张条码照片。';
    }
  }

  // Read the visible center of the preview, not the cropped edges outside it.
  function drawVideo(canvas, ctx) {
    const w = video.videoWidth, h = video.videoHeight;
    const ratio = video.clientWidth && video.clientHeight ? video.clientWidth/video.clientHeight : 1.6;
    const width = Math.min(w, h * ratio);
    const height = Math.min(h, w / ratio) * .68;
    const scale = Math.min(1, 1280 / width);
    const outW = Math.round(width * scale), outH = Math.round(height * scale);
    if (canvas.width !== outW || canvas.height !== outH) {
      canvas.width = outW;
      canvas.height = outH;
    }
    ctx.drawImage(video, (w-width)/2, (h-height)/2, width, height, 0, 0, outW, outH);
  }

  function drawImage(canvas, ctx, image, rotate) {
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.round(image.naturalWidth * scale);
    const h = Math.round(image.naturalHeight * scale);
    canvas.width = rotate ? h : w;
    canvas.height = rotate ? w : h;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (rotate) { ctx.translate(h, 0); ctx.rotate(Math.PI/2); }
    ctx.drawImage(image, 0, 0, w, h);
  }

  window.installBarcodeScanner = ({onOpen, hasCode, onMatch, onManual}) => {
    let active = null;
    const running = session => active === session && dialog.hasAttribute('open');

    // A late permission grant or decoder response must never revive a closed scan.
    function stop() {
      const session = active;
      active = null;
      if (!session) return;
      clearTimeout(session.timer);
      clearTimeout(session.timeout);
      stopTracks(session.stream);
      video.srcObject = null;
      session.canvas.width = session.canvas.height = 0;
    }

    function end(message, canRetry = true) {
      stop();
      preview.hidden = true;
      status.textContent = message;
      retry.hidden = !canRetry;
    }

    function close() {
      stop();
      if (dialog.open && dialog.close) dialog.close();
      else dialog.removeAttribute('open');
    }

    function begin(live) {
      stop();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      const session = {live, canvas, ctx, detector:nativeReader(), frames:0};
      active = session;
      preview.hidden = !live;
      retry.hidden = true;
      status.textContent = live ? '正在打开相机，请允许访问摄像头…' : '正在识别照片中的条码…';
      return session;
    }

    async function read(session) {
      const {canvas, ctx, live} = session;
      if (session.detector) {
        try {
          const codes = (await detect(session.detector,canvas))
            .map(hit => String(hit.rawValue).trim()).filter(valid);
          if (!running(session)) return '';
          if (new Set(codes).size > 1) {
            end('识别到多个条码，请只保留要查询的商品条码。');
            return '';
          }
          if (codes.length) return codes[0];
          if (live && ++session.frames % 4 !== 0) return '';
        } catch { session.detector = null; }
      }
      if (!running(session)) return '';
      const decode = await loadReader();
      if (!running(session)) return '';
      if (!decode) {
        if (!session.detector) end('识别组件加载失败，请检查网络后重试。');
        return '';
      }
      const code = decode(ctx.getImageData(0,0,canvas.width,canvas.height), !live);
      return valid(code) ? code : '';
    }

    function accept(code) {
      if (!hasCode(code)) {
        end('尚未收录条码 ' + code + '，请重新扫码或输入产品名称。');
        return;
      }
      close();
      onMatch(code);
    }

    async function scanFrame(session) {
      if (!running(session)) return;
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        try {
          drawVideo(session.canvas, session.ctx);
          const code = await read(session);
          if (!running(session)) return;
          if (code) return accept(code);
          if (Date.now() - session.started > 6500) {
            status.textContent = '请让条码完整入框，保持水平。若画面模糊，可稍微拉远并避开反光。';
          }
        } catch {
          if (running(session)) end('暂时无法读取相机画面，请重新扫码或选择照片。');
          return;
        }
      }
      session.timer = setTimeout(() => scanFrame(session), 140);
    }

    async function openCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        end('当前浏览器无法调用相机，请使用手机系统浏览器打开，或从相册选择照片。',false);
        return;
      }
      const session = begin(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio:false, video:{facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1080}}
        });
        if (!running(session)) { stopTracks(stream); return; }
        session.stream = stream;
        const track = stream.getVideoTracks()[0];
        track.addEventListener('ended', () => {
          if (running(session)) end('相机已暂停，请重新扫码。');
        }, {once:true});
        video.muted = true;
        video.srcObject = stream;
        session.timeout = setTimeout(() => {
          if (running(session) && (!session.started || video.readyState < 2 || !video.videoWidth)) {
            end('没有收到相机画面，请重试或选择照片。');
          }
        }, 10000);
        await video.play();
        if (!running(session)) return;
        status.textContent = '将包装上的 13 位商品条码横向对准框内，识别后自动查价。';
        session.started = Date.now();
        scanFrame(session);
      } catch (error) {
        if (running(session)) end(cameraMessage(error));
      }
    }

    async function scanPhoto(selected) {
      const session = begin(false);
      const url = URL.createObjectURL(selected);
      try {
        const image = new Image();
        await new Promise((resolve,reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = url;
        });
        for (const rotate of [false,true]) {
          if (!running(session)) return;
          drawImage(session.canvas,session.ctx,image,rotate);
          const code = await read(session);
          if (!running(session)) return;
          if (code) return accept(code);
        }
        end('没有识别到 13 位商品条码，请选择一张条码完整、清晰的照片。');
      } catch {
        if (running(session)) end('无法读取这张照片，请换一张清晰的条码照片。');
      } finally { URL.revokeObjectURL(url); }
    }

    const trigger = $('scan');
    trigger.disabled = false;
    trigger.onclick = () => {
      onOpen();
      if (dialog.showModal) dialog.showModal();
      else {
        dialog.classList.add('legacy');
        dialog.setAttribute('open','');
        $('scanClose').focus();
      }
      openCamera();
    };
    $('scanClose').onclick = close;
    $('scanManual').onclick = () => { close(); onManual(); };
    $('scanPhoto').onclick = () => {
      if (active) end('相机已暂停，请选择条码照片或重新扫码。');
      file.click();
    };
    file.onchange = () => {
      const selected = file.files[0];
      file.value = '';
      if (selected && dialog.hasAttribute('open')) scanPhoto(selected);
    };
    retry.onclick = openCamera;
    dialog.addEventListener('close', () => { if (!dialog.open) stop(); });
    dialog.addEventListener('cancel',stop);
    window.addEventListener('pagehide', close);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && active?.live) end('相机已暂停，请重新扫码。');
    });
  };
})();

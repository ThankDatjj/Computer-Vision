// auto-identify.js — Điều khiển quy trình nhận diện sản phẩm tự động & định giá thanh lý
(function() {
  const state = {
    activeSlot: 'front', // 'front' | 'back'
    images: {
      front: null, // { blob, dataUrl, width, height }
      back: null
    },
    stream: null,
    identified: null,
    valuation: null
  };

  // DOM Elements
  const stepNav1 = document.getElementById('step-nav-1');
  const stepNav2 = document.getElementById('step-nav-2');
  const stepNav3 = document.getElementById('step-nav-3');

  const viewStep1 = document.getElementById('view-step-1');
  const viewStep2 = document.getElementById('view-step-2');
  const viewStep3 = document.getElementById('view-step-3');
  const viewLoading = document.getElementById('view-loading');
  const loadingText = document.getElementById('loading-text');
  const loadingSub = document.getElementById('loading-sub');

  const tabWebcam = document.getElementById('tab-webcam');
  const tabUpload = document.getElementById('tab-upload');
  const paneWebcam = document.getElementById('pane-webcam');
  const paneUpload = document.getElementById('pane-upload');

  const video = document.getElementById('video');
  const btnSnap = document.getElementById('btn-snap');
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const uploadTargetName = document.getElementById('upload-target-name');
  const camTargetBadge = document.getElementById('cam-target-badge');

  const slotFront = document.getElementById('slot-front');
  const slotBack = document.getElementById('slot-back');
  const imgFront = document.getElementById('img-front');
  const imgBack = document.getElementById('img-back');
  const btnStartIdentify = document.getElementById('btn-start-identify');

  // Step 2 elements
  const detectConfidence = document.getElementById('detect-confidence');
  const detectName = document.getElementById('detect-name');
  const detectCat = document.getElementById('detect-cat');
  const detectDesc = document.getElementById('detect-desc');
  const inputConfirmName = document.getElementById('input-confirm-name');
  const candidateChips = document.getElementById('candidate-chips');
  const btnBackStep1 = document.getElementById('btn-back-step1');
  const btnConfirmPricing = document.getElementById('btn-confirm-pricing');

  // Step 3 elements
  const resProductHeader = document.getElementById('res-product-header');
  const resCondPct = document.getElementById('res-cond-pct');
  const resCondLabel = document.getElementById('res-cond-label');
  const resRing = document.getElementById('res-ring');
  const priceTierFast = document.getElementById('price-tier-fast');
  const priceTierFair = document.getElementById('price-tier-fair');
  const priceTierFairRange = document.getElementById('price-tier-fair-range');
  const priceTierOptimistic = document.getElementById('price-tier-optimistic');
  const resBasisText = document.getElementById('res-basis-text');
  const resPostTemplate = document.getElementById('res-post-template');
  const btnCopyPostInline = document.getElementById('btn-copy-post-inline');
  const btnCopyTemplate = document.getElementById('btn-copy-template');
  const btnSellFast = document.getElementById('btn-sell-fast');
  const btnRestartAuto = document.getElementById('btn-restart-auto');
  const marketBox = document.getElementById('market-box');
  const marketRefsItems = document.getElementById('market-refs-items');
  const toast = document.getElementById('toast');

  // Khởi động Webcam
  async function initWebcam() {
    try {
      if (state.stream) {
        state.stream.getTracks().forEach(t => t.stop());
      }
      const constraints = {
        video: {
          width: { ideal: 1280 },
          height: { ideal: 960 },
          facingMode: 'environment'
        },
        audio: false
      };
      state.stream = await navigator.mediaDevices.getUserMedia(constraints);
      video.srcObject = state.stream;
    } catch (err) {
      console.warn('Không thể mở webcam:', err);
      showToast('Không thể bật webcam. Bạn có thể chuyển sang tab Tải ảnh!');
    }
  }

  // Chọn slot ảnh đang tương tác
  function selectSlot(angle) {
    state.activeSlot = angle;
    slotFront.classList.toggle('active', angle === 'front');
    slotBack.classList.toggle('active', angle === 'back');

    const name = angle === 'front' ? 'Mặt trước (Bắt buộc)' : 'Mặt sau / Tem nhãn thông số';
    camTargetBadge.textContent = name;
    uploadTargetName.textContent = name;
  }

  slotFront.addEventListener('click', () => selectSlot('front'));
  slotBack.addEventListener('click', () => selectSlot('back'));

  // Chụp ảnh từ webcam
  btnSnap.addEventListener('click', () => {
    if (!video.videoWidth) {
      showToast('Camera chưa sẵn sàng!');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0);

    canvas.toBlob(blob => {
      saveImage(state.activeSlot, blob, canvas.toDataURL('image/jpeg', 0.9), canvas.width, canvas.height);
      // Nếu vừa chụp mặt trước xong và chưa có mặt sau, tự động chuyển focus sang mặt sau
      if (state.activeSlot === 'front' && !state.images.back) {
        selectSlot('back');
      }
    }, 'image/jpeg', 0.9);
  });

  // Lưu ảnh vào slot
  function saveImage(angle, blob, dataUrl, width, height) {
    state.images[angle] = { blob, dataUrl, width, height };

    if (angle === 'front') {
      imgFront.src = dataUrl;
      slotFront.classList.add('filled');
    } else {
      imgBack.src = dataUrl;
      slotBack.classList.add('filled');
    }

    // Cần tối thiểu ảnh mặt trước
    btnStartIdentify.disabled = !state.images.front;
    showToast(`Đã nạp ảnh ${angle === 'front' ? 'Mặt trước' : 'Mặt sau'}!`);
  }

  // Chuyển tab Webcam / Upload
  tabWebcam.addEventListener('click', () => {
    tabWebcam.classList.add('active');
    tabUpload.classList.remove('active');
    paneWebcam.style.display = 'block';
    paneUpload.style.display = 'none';
    initWebcam();
  });

  tabUpload.addEventListener('click', () => {
    tabUpload.classList.add('active');
    tabWebcam.classList.remove('active');
    paneWebcam.style.display = 'none';
    paneUpload.style.display = 'block';
    if (state.stream) {
      state.stream.getTracks().forEach(t => t.stop());
    }
  });

  // Tải ảnh từ máy
  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (file) handleUploadedFile(file);
    fileInput.value = '';
  });

  dropzone.addEventListener('dragover', e => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer.files?.[0];
    if (file) handleUploadedFile(file);
  });

  function handleUploadedFile(file) {
    const reader = new FileReader();
    reader.onload = ev => {
      const dataUrl = ev.target.result;
      const img = new Image();
      img.onload = () => {
        saveImage(state.activeSlot, file, dataUrl, img.width, img.height);
        if (state.activeSlot === 'front' && !state.images.back) {
          selectSlot('back');
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  // BƯỚC 1 -> BƯỚC 2: Gọi API Nhận diện
  btnStartIdentify.addEventListener('click', async () => {
    if (!state.images.front) {
      showToast('Vui lòng chụp ảnh mặt trước của sản phẩm!');
      return;
    }

    setNavStep(2);
    viewStep1.style.display = 'none';
    viewLoading.style.display = 'block';
    loadingText.textContent = 'AI đang nhận diện sản phẩm…';
    loadingSub.textContent = 'Quét hình dáng ngoại quan, tìm kiếm logo và đọc tem nhãn thông số';

    try {
      const form = new FormData();
      if (state.images.front) form.append('front', state.images.front.blob, 'front.jpg');
      if (state.images.back) form.append('back', state.images.back.blob, 'back.jpg');

      const res = await fetch('/api/auto-valuation/identify', {
        method: 'POST',
        body: form
      });

      const data = await res.json();
      if (!res.ok || !data.identification) {
        throw new Error(data.error || 'Không thể nhận diện sản phẩm');
      }

      state.identified = data.identification;
      renderIdentification(state.identified);

      viewLoading.style.display = 'none';
      viewStep2.style.display = 'block';
    } catch (err) {
      console.error(err);
      viewLoading.style.display = 'none';
      viewStep1.style.display = 'block';
      setNavStep(1);
      showToast('Lỗi: ' + err.message);
    }
  });

  function renderIdentification(info) {
    const pct = Math.round((info.confidence || 0.85) * 100);
    detectConfidence.textContent = `✨ Độ tin cậy AI: ${pct}%`;
    detectName.textContent = info.detectedName || 'Thiết bị công nghệ';
    detectCat.textContent = `Danh mục: ${info.category || 'Khác'} | Thương hiệu: ${info.brand || 'Chưa rõ'}`;
    detectDesc.textContent = info.description || '';
    inputConfirmName.value = info.detectedName || '';

    // Render candidate chips
    candidateChips.innerHTML = '';
    const candidates = [info.detectedName, ...(info.candidateAlternatives || [])].filter(Boolean);
    const unique = [...new Set(candidates)];

    unique.forEach((cand, idx) => {
      const chip = document.createElement('span');
      chip.className = 'candidate-chip' + (idx === 0 ? ' selected' : '');
      chip.textContent = cand;
      chip.addEventListener('click', () => {
        document.querySelectorAll('.candidate-chip').forEach(c => c.classList.remove('selected'));
        chip.classList.add('selected');
        inputConfirmName.value = cand;
      });
      candidateChips.appendChild(chip);
    });
  }

  // Quay lại chụp lại ảnh
  btnBackStep1.addEventListener('click', () => {
    viewStep2.style.display = 'none';
    viewStep1.style.display = 'block';
    setNavStep(1);
  });

  // BƯỚC 2 -> BƯỚC 3: Xác nhận tên & Định giá thanh lý
  btnConfirmPricing.addEventListener('click', async () => {
    const finalName = inputConfirmName.value.trim();
    if (!finalName) {
      showToast('Vui lòng nhập tên sản phẩm!');
      return;
    }

    setNavStep(3);
    viewStep2.style.display = 'none';
    viewLoading.style.display = 'block';
    loadingText.textContent = `Đang khảo sát giá thị trường cho "${finalName}"…`;
    loadingSub.textContent = 'Tra cứu giá máy mới (Websosanh) & đối chiếu tin rao Chợ Tốt thực tế';

    try {
      const form = new FormData();
      form.append('name', finalName);
      form.append('category', state.identified?.category || 'Thiết bị điện tử khác');

      if (state.images.front) {
        form.append('front', state.images.front.blob, 'front.jpg');
        form.append('front_width', state.images.front.width);
        form.append('front_height', state.images.front.height);
      }
      if (state.images.back) {
        form.append('back', state.images.back.blob, 'back.jpg');
        form.append('back_width', state.images.back.width);
        form.append('back_height', state.images.back.height);
      }

      const res = await fetch('/api/auto-valuation/estimate', {
        method: 'POST',
        body: form
      });

      const data = await res.json();
      if (!res.ok || !data.valuation) {
        throw new Error(data.error || 'Không thể định giá sản phẩm');
      }

      state.valuation = data;
      renderValuation(data);

      viewLoading.style.display = 'none';
      viewStep3.style.display = 'block';
    } catch (err) {
      console.error(err);
      viewLoading.style.display = 'none';
      viewStep2.style.display = 'block';
      setNavStep(2);
      showToast('Lỗi: ' + err.message);
    }
  });

  // Hiển thị kết quả định giá
  function renderValuation(data) {
    const { product, conditionResult, valuation, marketReferences } = data;
    const condPct = conditionResult?.overall_condition_percent || 85;

    resProductHeader.textContent = `Sản phẩm: ${product.name} (Đã xác nhận)`;
    resCondPct.textContent = `${condPct}%`;

    // Màu vòng tròn độ mới
    const ringColor = condPct >= 90 ? '#10b981' : (condPct >= 75 ? 'var(--cyan)' : '#f59e0b');
    resRing.style.background = `conic-gradient(${ringColor} ${condPct * 3.6}deg, var(--line) 0deg)`;
    resCondLabel.textContent = `Độ mới ngoại quan: ${condPct >= 90 ? 'Như mới (Like New)' : (condPct >= 80 ? 'Rất tốt' : 'Bình thường')}`;

    // 3 Mức giá thanh lý
    const tiers = valuation.pricingTiers || {};
    priceTierFast.textContent = (tiers.instantCash?.price || 0).toLocaleString('vi-VN') + ' đ';
    priceTierFair.textContent = (tiers.fairMarket?.price || 0).toLocaleString('vi-VN') + ' đ';
    priceTierOptimistic.textContent = (tiers.optimistic?.price || 0).toLocaleString('vi-VN') + ' đ';

    if (tiers.fairMarket?.priceRange) {
      priceTierFairRange.textContent = `Dao động: ${tiers.fairMarket.priceRange.min.toLocaleString('vi-VN')} đ – ${tiers.fairMarket.priceRange.max.toLocaleString('vi-VN')} đ`;
    }

    resBasisText.textContent = valuation.calculationBasis || 'Tính toán kết hợp giá thị trường & độ mới.';
    resPostTemplate.value = valuation.postTemplate || '';

    // Tham chiếu thị trường
    marketRefsItems.innerHTML = '';
    const brandNew = marketReferences?.brandNew || [];
    const used = marketReferences?.used || [];

    if (brandNew.length > 0 || used.length > 0) {
      marketBox.style.display = 'block';

      brandNew.slice(0, 3).forEach(item => {
        const div = document.createElement('div');
        div.className = 'market-item';
        div.innerHTML = `
          <div class="market-info">
            <div class="market-name">✨ [Máy mới] ${escapeHtml(item.name)}</div>
            <div class="market-meta">Nguồn: ${escapeHtml(item.source || 'Websosanh')}</div>
          </div>
          <div class="market-price">${Number(item.price).toLocaleString('vi-VN')} đ</div>
        `;
        marketRefsItems.appendChild(div);
      });

      used.slice(0, 3).forEach(item => {
        const div = document.createElement('div');
        div.className = 'market-item';
        div.innerHTML = `
          <div class="market-info">
            <div class="market-name">📦 [Chợ Tốt đồ cũ] ${escapeHtml(item.name)}</div>
            <div class="market-meta">Khu vực: ${escapeHtml(item.location || 'Toàn quốc')}</div>
          </div>
          <div class="market-price">${Number(item.price).toLocaleString('vi-VN')} đ</div>
        `;
        marketRefsItems.appendChild(div);
      });
    } else {
      marketBox.style.display = 'none';
    }
  }

  // Sao chép bài đăng mẫu
  function copyPost() {
    if (!resPostTemplate.value) return;
    navigator.clipboard.writeText(resPostTemplate.value).then(() => {
      showToast('Đã sao chép nội dung bài đăng thanh lý!');
    }).catch(() => {
      resPostTemplate.select();
      document.execCommand('copy');
      showToast('Đã sao chép nội dung!');
    });
  }

  btnCopyPostInline?.addEventListener('click', copyPost);
  btnCopyTemplate?.addEventListener('click', copyPost);

  btnSellFast?.addEventListener('click', () => {
    showToast('UniMart đã ghi nhận yêu cầu bán nhanh! Vui lòng liên hệ hotline hỗ trợ.');
  });

  // Quét lại
  btnRestartAuto?.addEventListener('click', () => {
    state.images.front = null;
    state.images.back = null;
    state.identified = null;
    state.valuation = null;
    imgFront.src = '';
    imgBack.src = '';
    slotFront.classList.remove('filled');
    slotBack.classList.remove('filled');
    btnStartIdentify.disabled = true;

    viewStep3.style.display = 'none';
    viewStep1.style.display = 'block';
    setNavStep(1);
    selectSlot('front');
    initWebcam();
  });

  function setNavStep(step) {
    stepNav1.classList.toggle('on', step >= 1);
    stepNav2.classList.toggle('on', step >= 2);
    stepNav3.classList.toggle('on', step >= 3);
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Init
  initWebcam();
})();

<?php
/**
 * Приём заявок и заказов из корзины с сайта grait-bet.by → Telegram + e-mail.
 *
 * НАСТРОЙКА (один раз):
 *   1. Создайте бота у @BotFather → получите токен вида 123456789:AA...
 *   2. Напишите своему боту любое сообщение, затем откройте
 *      https://api.telegram.org/bot<ТОКЕН>/getUpdates — в ответе найдите "chat":{"id": ...}
 *      (для группы: добавьте бота в группу, id будет отрицательным, например -100123...)
 *   3. Впишите значения ниже ИЛИ создайте рядом файл config.php (см. config.sample.php) —
 *      он имеет приоритет и не перезаписывается при новой выгрузке сайта.
 *
 * Защита: только POST с этого же сайта, honeypot-поле, проверка времени заполнения,
 * ограничение частоты по IP, валидация и экранирование всех полей.
 */

const TELEGRAM_BOT_TOKEN = '';           // ← вставьте токен бота
const TELEGRAM_CHAT_ID   = '';           // ← вставьте chat_id
const LEAD_EMAIL         = '8525151@mail.ru';
const ALLOWED_HOSTS      = ['grait-bet.by', 'www.grait-bet.by'];
const RATE_LIMIT         = 5;            // заявок с одного IP...
const RATE_WINDOW        = 600;          // ...за 10 минут
const MIN_FILL_SECONDS   = 3;            // быстрее — это бот

date_default_timezone_set('Europe/Minsk');

$cfg = [
    'token'  => TELEGRAM_BOT_TOKEN,
    'chat'   => TELEGRAM_CHAT_ID,
    'email'  => LEAD_EMAIL,
    'hosts'  => ALLOWED_HOSTS,
];
if (is_file(__DIR__ . '/config.php')) {
    $over = include __DIR__ . '/config.php';
    if (is_array($over)) $cfg = array_merge($cfg, array_filter($over, fn($v) => $v !== '' && $v !== null));
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function respond(int $code, array $data): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') respond(405, ['ok' => false, 'error' => 'Method not allowed']);

// Запрос должен прийти с нашего сайта
$origin = $_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? '');
$originHost = $origin ? strtolower((string) parse_url($origin, PHP_URL_HOST)) : '';
$selfHost = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
if ($originHost === '' || ($originHost !== $selfHost && !in_array($originHost, $cfg['hosts'], true))) {
    respond(403, ['ok' => false, 'error' => 'Forbidden']);
}

$raw = file_get_contents('php://input', false, null, 0, 40000);
$in = json_decode($raw ?: '', true);
if (!is_array($in)) $in = $_POST;

$field = function (string $key, int $max) use ($in): string {
    $v = isset($in[$key]) && is_scalar($in[$key]) ? (string) $in[$key] : '';
    $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
    return mb_substr(trim($v), 0, $max);
};

// Honeypot и слишком быстрое заполнение — молча «принимаем», чтобы бот не подбирал обход
if ($field('website', 200) !== '') respond(200, ['ok' => true]);
// elapsed — сколько мс форма была открыта (считает браузер, не зависит от часов сервера)
$elapsed = isset($in['elapsed']) ? (int) $in['elapsed'] : -1;
if ($elapsed >= 0 && $elapsed < MIN_FILL_SECONDS * 1000) respond(200, ['ok' => true]);

// Ограничение частоты по IP
$ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
$rateFile = rtrim(sys_get_temp_dir(), '/') . '/gb_lead_' . md5($ip);
$now = time();
$hits = is_file($rateFile) ? array_filter(array_map('intval', explode(',', (string) file_get_contents($rateFile))), fn($t) => $t > $now - RATE_WINDOW) : [];
if (count($hits) >= RATE_LIMIT) respond(429, ['ok' => false, 'error' => 'Слишком много заявок. Позвоните нам: +375 (29) 852-51-51']);
$hits[] = $now;
@file_put_contents($rateFile, implode(',', $hits), LOCK_EX);

$types = ['callback' => 'Обратный звонок', 'order' => 'Заказ', 'estimate' => 'Расчёт из калькулятора', 'question' => 'Вопрос', 'cart' => 'Заказ'];
$type     = $field('type', 20);
$typeName = $types[$type] ?? 'Заявка';
$name     = $field('name', 60);
$phone    = $field('phone', 30);
$comment  = $field('comment', 1000);
$product  = $field('product', 200);
$estimate = $field('estimate', 8000);
$page     = $field('page', 200);

$digits = preg_replace('/\D/', '', $phone);
if (strlen($digits) < 9 || strlen($digits) > 15) respond(422, ['ok' => false, 'error' => 'Проверьте номер телефона']);

// Заказ из корзины: обязательны фамилия, имя, состав и согласие на обработку данных
$isCart = $type === 'cart';
$fio = trim(implode(' ', array_filter([$field('lastName', 60), $field('firstName', 60), $field('middleName', 60)], fn($v) => $v !== '')));
$org = $field('org', 150);
$unp = $field('unp', 20);
$order = '';
if ($isCart) {
    if ($field('lastName', 60) === '' || $field('firstName', 60) === '') respond(422, ['ok' => false, 'error' => 'Укажите фамилию и имя']);
    if ($estimate === '') respond(422, ['ok' => false, 'error' => 'Корзина пуста']);
    if (($in['consent'] ?? false) !== true) respond(422, ['ok' => false, 'error' => 'Нужно согласие на обработку персональных данных']);
    $order = 'GB-' . date('ymd') . '-' . random_int(1000, 9999);
}

$h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$lines = ["🧱 <b>{$h($typeName)}" . ($order !== '' ? " № {$order}" : '') . "</b> с сайта grait-bet.by", ''];
if ($fio !== '')      $lines[] = '👤 <b>ФИО:</b> ' . $h($fio);
if ($org !== '')      $lines[] = '🏢 <b>Организация:</b> ' . $h($org) . ($unp !== '' ? ', УНП ' . $h($unp) : '');
$lines[] = '📞 <b>Телефон:</b> ' . $h($phone);
if ($name !== '')     $lines[] = '👤 <b>Имя:</b> ' . $h($name);
if ($product !== '')  $lines[] = '📦 <b>Товар:</b> ' . $h($product);
if ($estimate !== '') { $lines[] = ''; $lines[] = $isCart ? '🛒 <b>Заказ:</b>' : '🧮 <b>Смета:</b>'; $lines[] = $h($estimate); }
if ($comment !== '')  { $lines[] = ''; $lines[] = '💬 ' . $h($comment); }
$lines[] = '';
$lines[] = '🔗 ' . $h($page ?: '/') . ' · ' . date('d.m.Y H:i');
$text = implode("\n", $lines);

// Telegram принимает не больше 4096 символов — длинный заказ делим по строкам
$chunks = [''];
foreach ($lines as $line) {
    foreach (mb_str_split($line, 3900) ?: [''] as $part) {
        $last = count($chunks) - 1;
        if (mb_strlen($chunks[$last]) + mb_strlen($part) + 1 > 3900) $chunks[] = $part;
        else $chunks[$last] .= ($chunks[$last] === '' ? '' : "\n") . $part;
    }
}

$sendTg = function (string $msg) use ($cfg): bool {
    $url = 'https://api.telegram.org/bot' . $cfg['token'] . '/sendMessage';
    $post = http_build_query(['chat_id' => $cfg['chat'], 'text' => $msg, 'parse_mode' => 'HTML', 'disable_web_page_preview' => 1]);
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $post, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
        $res = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
    } else {
        $res = @file_get_contents($url, false, stream_context_create(['http' => ['method' => 'POST', 'header' => 'Content-Type: application/x-www-form-urlencoded', 'content' => $post, 'timeout' => 10]]));
        $code = $res ? 200 : 0;
    }
    return $code === 200 && is_string($res) && strpos($res, '"ok":true') !== false;
};

$sentTg = false;
if ($cfg['token'] !== '' && $cfg['chat'] !== '') {
    $sentTg = true;
    foreach ($chunks as $chunk) $sentTg = $sendTg($chunk) && $sentTg;
}

// Дублируем на почту
$sentMail = false;
if ($cfg['email'] !== '') {
    $plain = html_entity_decode(strip_tags($text), ENT_QUOTES, 'UTF-8');
    $title = $order !== '' ? "Заказ {$order}: {$fio}, {$phone}" : "{$typeName}: {$phone}";
    $subject = mb_encode_mimeheader($title, 'UTF-8', 'B', "\r\n");
    $host = $selfHost ?: 'grait-bet.by';
    $headers = implode("\r\n", [
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        "From: =?UTF-8?B?" . base64_encode('Сайт Grait-Bet') . "?= <noreply@{$host}>",
    ]);
    $sentMail = @mail($cfg['email'], $subject, chunk_split(base64_encode($plain)), $headers);
}

// Резервный журнал (закрыт от просмотра в .htaccess)
@file_put_contents(__DIR__ . '/leads.log', date('c') . "\t" . str_replace(["\n", "\t"], [' | ', ' '], strip_tags($text)) . "\n", FILE_APPEND | LOCK_EX);

if (!$sentTg && !$sentMail) respond(502, ['ok' => false, 'error' => 'Не удалось отправить заявку. Позвоните нам: +375 (29) 852-51-51']);
respond(200, $order !== '' ? ['ok' => true, 'order' => $order] : ['ok' => true]);

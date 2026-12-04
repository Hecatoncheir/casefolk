# Casefolk

Демонстрационный сайт мастерской персональных компьютеров: главная страница, конструктор внешнего вида MODCASE HYPER и библиотека SVG.

Сайт: https://hecatoncheir.github.io/casefolk/

## Возможности

- Выбор материала, цвета рамы и панелей, размера и вентиляторов. Для боковой панели пока доступна сетка. Поле `panelType` сохраняется в JSON сборки.
- Стилизованный векторный предпросмотр, включая вид внутри.
- Пожелания по комплектующим, итоговый состав и скачивание JSON.
- Страница «Мои сборки» с именованными вариантами и векторными превью, открытием в конструкторе, сохранением изменений и копий, удалением и отменой удаления.
- Заказ сборки с итогового шага. Сервер сохраняет контакты, комментарий и конфигурацию в JSON. В закрытом разделе заказов можно искать по номеру и контактам, выбирать диапазон дат, экспортировать один заказ или весь отфильтрованный список и открывать сборку в конструкторе.
- Импорт JSON файлом или из буфера обмена, включая ручную вставку текста, и экспорт конфигураций. Некорректные данные не заменяют текущий вариант.
- Копирование JSON текущего варианта и каждой сохранённой сборки для отправки без скачивания файла. Если браузер запрещает запись в буфер, JSON открывается для ручного копирования.
- «Поделиться ссылкой» в конструкторе и у каждой сохранённой сборки. Ссылка содержит снимок названия и параметров в URL-фрагменте `#constructor?build=v1.…` и открывает новый вариант без ручного импорта. Список получателя не меняется до явного сохранения; дальнейшие изменения автора не меняют уже отправленную ссылку. Повреждённые ссылки не заменяют текущую конфигурацию. При запрете записи в буфер ссылка открывается для ручного копирования.
- Список хранится в `localStorage` браузера в ключе `casefolk:v1:builds`; черновик и контекст редактирования — отдельно. Старое единственное сохранение переносится автоматически с сохранением исходного ключа.
- Страница `brand.html` с отдельными SVG и архивом.
- Работа по вложенному пути GitHub Pages, адаптивная вёрстка и управление с клавиатуры.
- Аккуратные переходы между экранами, плавная смена цветов и поддержка системной настройки уменьшения движения.
- Три SVG-состояния одного персонажа: образцы материалов на шаге корпуса, процессор на шаге комплектующих и список проверки в итоговом составе.

Предпросмотр иллюстрирует конфигурацию. Стоимость, наличие материалов и совместимость деталей уточняются после заказа. Черновики и личная библиотека сборок хранятся в браузере. Контакты и состав отправленного заказа сохраняются на сервере Casefolk.

## Запуск

Требуется Node.js 22 или новее.

```sh
npm ci
npm run check
npm test
npm run build
npm run dev
```

Откройте http://127.0.0.1:4173/casefolk/ . Конструктор использует ES-модули, поэтому сайт нужно запускать через HTTP, а не открывать `index.html` как локальный файл.

```sh
# Для браузерных проверок в Linux:
npx playwright install --with-deps chromium
CI=true npm run test:browser

# Локально в Windows используется установленный Chrome:
npm run test:browser
```

## Заказы

Для локальной проверки соберите сайт, задайте логин и пароль и запустите сервер. Для оформления откройте `http://127.0.0.1:4173/casefolk/#summary`. Список заказов доступен по адресу `http://127.0.0.1:4173/casefolk/admin/`.

```bash
export CASEFOLK_ADMIN_USER=operator
read -rs -p 'Пароль администратора: ' CASEFOLK_ADMIN_PASSWORD
printf '\n'
export CASEFOLK_ADMIN_PASSWORD
npm run build && npm run dev
```

По умолчанию файлы сохраняются в `var/orders/`. Переменная `CASEFOLK_ORDERS_DIR` задаёт другой каталог вне `dist/`. Имя файла имеет формат `номер-ДД_ММ_ГГГГ.json`, дата берётся по Москве. Один JSON содержит данные одного заказа. Публикуемый на GitHub Pages вариант служит для просмотра и редактирования сборок. Для приёма заказов нужен сервер Node.js.

Для запуска в K3s создайте Secret `casefolk-orders` в пространстве имён `casefolk`. Укажите `CASEFOLK_ADMIN_USER`, `CASEFOLK_ADMIN_PASSWORD` и `CASEFOLK_ORDER_ORIGIN` с публичным HTTPS-адресом без пути. Раздел заказов открывается по `/casefolk/admin/` на этом адресе.

Направьте HTTPS-трафик для `/casefolk/` на внутренний порт `8081` сервиса `casefolk`. HTTPS-прокси должен сохранить `Host` и выставлять `X-Forwarded-Proto: https` после завершения TLS. Для посетителей на публичном HTTP-порту `8080` кнопка «Заказать» откроет тот же вариант сборки по HTTPS. Файлы заказов лежат в PVC `casefolk-orders` и сохраняются при замене контейнера. [Постоянные тома в K3s](https://docs.k3s.io/add-ons/storage)

### Почтовые уведомления

Откройте вкладку «Уведомления» в разделе заказов, введите по одному адресу получателя в строке и сохраните список. Письмо о новом заказе содержит его номер и ссылку на админку.

Для отправки настройте SMTP с TLS. Задайте `CASEFOLK_SMTP_HOST`, `CASEFOLK_SMTP_PORT` (по умолчанию `465`), `CASEFOLK_SMTP_USER`, `CASEFOLK_SMTP_PASSWORD` и `CASEFOLK_SMTP_FROM` с адресом отправителя. В K3s добавьте эти значения в Secret `casefolk-orders` и перезапустите Deployment. Адреса получателей хранятся на томе заказов, а письмо отправляется после записи JSON. При сбое SMTP заказ доступен в админке, причина сбоя записывается в журнал сервера.

## Развёртывание на Raspberry Pi через Docker Hub

Запускайте команды из корня репозитория в одном сеансе Bash. Для сборки нужны Node.js 22+ и Docker, для обновления через API — `curl` и `jq`. Kubernetes работает на Raspberry Pi с K3s.

### 1. Собрать ARM64-образ

Выберите коммит для публикации. Метка `sha-…` содержит его короткий идентификатор. `npm run build` подготовит файлы сайта в `dist/`, а Docker упакует их вместе с сервером Node.js для `linux/arm64`.

```bash
IMAGE="docker.io/ras121354/casefolk:sha-$(git rev-parse --short=12 HEAD)"

npm run check && npm test && npm run build &&
  docker build --pull --platform linux/arm64 \
    --file deploy/Dockerfile --tag "$IMAGE" .
```

При использовании устаревшего сборщика Docker добавьте `DOCKER_BUILDKIT=0` перед `docker build`.

### 2. Опубликовать образ в Docker Hub

Подтвердите вход в Docker Hub под `ras121354`. После публикации получите SHA-256 образа. Ссылка `DEPLOY_IMAGE` закрепляет конкретное содержимое образа для Kubernetes.

```bash
DEPLOY_IMAGE=''
docker login &&
  docker push --platform linux/arm64 "$IMAGE" &&
  DIGEST=$(docker image inspect --format '{{json .RepoDigests}}' "$IMAGE" |
    jq -er 'map(capture("^(docker[.]io/)?ras121354/casefolk@(?<digest>sha256:[0-9a-f]{64})$").digest) | first') &&
  DEPLOY_IMAGE="$IMAGE@$DIGEST"
```

### 3. Развернуть или обновить в K3s

При первом запуске создайте в кластере `main` пространство имён `casefolk`. Подготовьте манифест для загрузки образа из Docker Hub, затем примените его в Headlamp через **Create → Apply**. Примените этот же манифест при переходе с версии на Nginx, чтобы добавить том заказов и внутренний порт прокси. При первом запуске на Pi должен быть свободен TCP-порт `8080`. [Создание ресурсов из YAML в Headlamp](https://headlamp.dev/blog/2026/05/15/kubernetes-dashboard-migration/#create-resources-using-yaml)

```bash
mkdir -p .artifacts
sed -e "s|docker.io/library/casefolk:local|${DEPLOY_IMAGE:?Сначала выполните шаг 2}|" \
    -e 's/imagePullPolicy: Never$/imagePullPolicy: IfNotPresent/' \
    deploy/k3s.yaml > .artifacts/casefolk-docker-hub.yaml
```

Для последующих обновлений образа передайте новый `DEPLOY_IMAGE` в API Headlamp. Токен берётся из локального файла `~/.local/state/pi-kubernetes/pi-admin.token`.

```bash
KUBE_DIR="$HOME/.local/state/pi-kubernetes"
URL='https://admin.hecatoncheir.netcraze.link/clusters/main/apis/apps/v1/namespaces/casefolk/deployments/casefolk'

casefolk_api() {
  local token
  token=$(<"$KUBE_DIR/pi-admin.token") || return
  printf 'Authorization: Bearer %s\n' "$token" |
    curl --silent --show-error --fail-with-body --max-time 15 --header @- "$@"
}

casefolk_api --request PATCH \
  --header 'Content-Type: application/strategic-merge-patch+json' \
  --data "$(jq -nc --arg image "${DEPLOY_IMAGE:?Сначала выполните шаг 2}" \
    '{spec:{template:{spec:{containers:[{name:"http",image:$image}]}}}}')" \
  "$URL" | jq -r '.spec.template.spec.containers[] | select(.name == "http") | .image'
```

### 4. Проверить запуск и доступ из интернета

Выполните запрос ниже после обновления. Команда вернёт `true`, когда Kubernetes обработает новое поколение Deployment и реплика станет доступна. При первом запуске статус можно посмотреть в Headlamp.

```bash
casefolk_api "$URL" | jq -e '
  .status.observedGeneration == .metadata.generation and
  .status.updatedReplicas == .spec.replicas and
  .status.availableReplicas == .spec.replicas
'
```

На Keenetic правило `Casefolk HTTP 8080` перенаправляет внешний IPv4 TCP `8080` на `192.168.1.144:8080`. Откройте сайт из внешней сети по HTTP. [Публичный адрес Casefolk](http://78-107-254-171.static.corbina.ru:8080/)

Инструкция по передаче образа в K3s архивом лежит в [deploy/README.md](deploy/README.md).

## Файлы

- `index.html`, `styles.css`, `js/` — самостоятельный сайт без зависимости от Codex.
- `assets/svg/` — логотип, надпись, персонаж, favicon, восемь иконок и общий лист.
- `downloads/casefolk-svg.zip` — архив SVG для скачивания.
- `assets/fonts/` — локальные Nunito (заголовки), Nunito Sans (интерфейс), JetBrains Mono (технические параметры) и их лицензии SIL Open Font License.
- `tests/` — проверки конфигурации, хранения и браузерных сценариев.
- `.github/workflows/pages.yml` — проверки и публикация содержимого `dist/` через GitHub Actions.

## Графика и модель корпуса

Айдентика векторизована по выбранному пользователем концепту Casefolk, созданному с помощью ImageGen. В SVG находятся настоящие контуры, включая контуры надписи; PNG, JPEG и ссылки на растровые подложки не встроены. Трассировка сохраняет характер исходного эскиза, но не является ручной перерисовкой геометрии.

Рисунок корпуса в конструкторе — самостоятельная схематичная иллюстрация интерфейса. Название и конструкция MODCASE HYPER принадлежат MODCASE / Haydn Bao. Коммерческое изготовление требует соответствующих прав. Исходные 3MF, STEP, Fusion 360, коммерческая лицензия и другие файлы модели в этот репозиторий не входят.

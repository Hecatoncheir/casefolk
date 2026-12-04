# Развёртывание Casefolk на Raspberry Pi

Собирайте комплект из корня репозитория на машине с Node.js 22+ и Docker. Raspberry Pi должен работать под 64-битной ОС с запущенным K3s. Все команды `kubectl` ниже выполняет K3s на Pi.

## Собрать и передать комплект

```sh
bash deploy/package-k3s.sh
```

На машине с устаревшим сборщиком Docker можно запустить `DOCKER_BUILDKIT=0 bash deploy/package-k3s.sh`. Сценарий выведет путь к каталогу `.artifacts/casefolk-k3s.XXXXXXXX` с архивом образа и манифестом `casefolk.yaml`. Манифест ссылается на метку образа по его идентификатору. Передавайте на Pi оба файла из одного каталога. [Справка Docker по сборке](https://docs.docker.com/reference/cli/docker/image/build/)

```sh
bundle=.artifacts/casefolk-k3s.XXXXXXXX
scp "$bundle/casefolk-arm64.tar" "$bundle/casefolk.yaml" pi@192.168.1.144:
ssh pi@192.168.1.144
```

## Запустить на Raspberry Pi

Проверьте, что узел `Ready` и TCP-порт `8080` свободен. Первая команда показывает состояние узла, вторая — сокеты хоста, третья — порты, уже выделенные контейнерам Kubernetes. Записи Casefolk ожидаемы при обновлении.

```sh
sudo k3s kubectl get nodes -o wide
sudo ss -ltn 'sport = :8080'
sudo k3s kubectl get pods -A \
  -o 'custom-columns=NS:.metadata.namespace,POD:.metadata.name,HOSTPORTS:.spec.containers[*].ports[*].hostPort'
```

Импортируйте образ в containerd K3s и примените манифест. Deployment запустит одну реплику с `hostPort: 8080`. [Импорт образов в K3s](https://docs.k3s.io/add-ons/import-images) · [Порты контейнера в Kubernetes](https://kubernetes.io/docs/reference/kubernetes-api/core/pod-v1/#ContainerPort)

```sh
sudo k3s ctr images import casefolk-arm64.tar && \
sudo k3s kubectl apply -f casefolk.yaml && \
sudo k3s kubectl -n casefolk rollout status deployment/casefolk --timeout=120s
```

Откройте [Casefolk на Raspberry Pi](http://192.168.1.144:8080/). Адрес `/` перенаправит на `/casefolk/`. С другой машины в локальной сети это можно проверить командой `curl -fsSL http://192.168.1.144:8080/`.

Для доступа из интернета укажите на маршрутизаторе перенаправление внешнего TCP `8080` на `192.168.1.144:8080`. На этом порту Nginx принимает HTTP. При запрете доступа браузера к буферу обмена сайт предлагает ручную вставку и копирование.

При обновлении повторите сборку, импорт и `apply` с новым комплектом. На время замены единственной реплики сайт кратковременно станет недоступен. Если предыдущий образ ещё есть в containerd, откатите обновление командой `sudo k3s kubectl -n casefolk rollout undo deployment/casefolk`.

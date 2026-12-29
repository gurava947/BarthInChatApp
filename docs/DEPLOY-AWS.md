# INChat ని AWS లో పెట్టడం: step by step

ఈ guide లో ఒక EC2 server మీద INChat ని Docker తో పెట్టడం ఉంది. సుమారు 20 మందికి సరిపోతుంది.
Vercel లో ఉన్న site ని ఇది మార్చదు. AWS లో అంతా పని చేస్తున్నాక మాత్రమే అందరినీ కొత్త address కి మార్చండి.
ప్రతి box ఏమిటి, తర్వాత ఎలా పెంచాలి అనేది [ARCHITECTURE-AWS.md](ARCHITECTURE-AWS.md) లో ఉంది.

ముఖ్యమైన మూడు విషయాలు:

1. Secrets (passwords, keys) server లోని `.env` file లో మాత్రమే ఉండాలి. chat లో, GitHub లో, screenshot లో పెట్టకండి.
2. ఈ files Docker లేని PC లో తయారయ్యాయి. నిజమైన test మొదటిసారి server మీద `docker compose up` చేసినప్పుడు జరుగుతుంది. error వస్తే `docker compose logs <service పేరు>` output పంపండి. `.env` పంపకండి.
3. ధరలు సుమారు మాత్రమే. AWS pricing page లో చూసుకోండి.

---

## 1. AWS account (Free plan)

1. https://aws.amazon.com/free కి వెళ్ళి **Create a Free Account** నొక్కండి.
2. Email, password, account name ఇవ్వండి. Phone number తో verify చేయండి.
3. Plan అడిగినప్పుడు **Free plan** ఎంచుకోండి (Paid plan కాదు). Card details అడుగుతారు, identity కోసం.
4. Free plan లో కొత్త account కి credits వస్తాయి (సుమారు $100, కొన్ని steps చేస్తే ఇంకో $100 వరకు). ఎంత మొత్తం, ఎన్ని నెలలు అనేది AWS Free Tier page లో confirm చేసుకోండి.
5. https://console.aws.amazon.com లో sign in అవ్వండి.

## 2. మొదట $5 budget alarm

1. Console పైన search box లో **Budgets** టైప్ చేసి ఓపెన్ చేయండి (Billing and Cost Management > Budgets).
2. **Create budget** > **Use a template (simplified)** > **Monthly cost budget**.
3. Budget amount: `5`. Email recipients: మీ email. **Create budget**.
4. Billing > **Billing preferences** లో Free Tier usage alerts ఆన్ చేయండి.

ఖర్చు $5 దాటబోతే email వస్తుంది.

## 3. Region: Mumbai

Console పైన కుడి వైపు region పేరు నొక్కి **Asia Pacific (Mumbai) ap-south-1** ఎంచుకోండి. EC2, S3 అన్నీ ఇదే region లో చేయండి.

## 4. EC2 server

1. Search లో **EC2** > **Launch instance**.
2. Name: `inchat`.
3. Application and OS Images: **Ubuntu** > **Ubuntu Server 24.04 LTS**. Architecture: **64-bit (x86)** (t3.small కి) లేదా **64-bit (Arm)** (t4g.small కి).
4. Instance type: **t3.small** (2 GB memory), లేదా **t4g.small** (Arm, సుమారు 20% తక్కువ ధర).
   **t3.micro (1 GB) వద్దు.** Postgres, app, coturn, Caddy, Valkey memory limits కలిపి 1.2 GB. 1 GB server లో memory అయిపోయి containers ఆగిపోతాయి.
5. Key pair: **Create new key pair** > పేరు `inchat-key`, type RSA, format `.pem` > **Create**. File download అవుతుంది. భద్రంగా ఉంచండి. GitHub లో పెట్టకండి.
6. Network settings > **Edit** > **Create security group**, పేరు `inchat-sg`. కింది rules add చేయండి:

   | Type | Protocol | Port | Source | ఎందుకు |
   | --- | --- | --- | --- | --- |
   | SSH | TCP | 22 | **My IP** (మీ IP మాత్రమే) | server లోకి login |
   | HTTP | TCP | 80 | Anywhere (0.0.0.0/0) | HTTPS certificate తీసుకోవడానికి |
   | HTTPS | TCP | 443 | Anywhere | app |
   | Custom TCP | TCP | 3478 | Anywhere | calls (TURN) |
   | Custom UDP | UDP | 3478 | Anywhere | calls (TURN) |
   | Custom TCP | TCP | 5349 | Anywhere | calls (TURN over TLS) |
   | Custom UDP | UDP | 49152-65535 | Anywhere | calls (TURN relay) |

   మీ internet IP మారితే SSH ఆగిపోతుంది. అప్పుడు EC2 > Security Groups > `inchat-sg` > Edit inbound rules లో SSH source ని మళ్ళీ **My IP** చేయండి.
7. Configure storage: **20 GiB**, type **gp3**.
8. **Launch instance**.

## 5. Elastic IP (మారని address)

Server restart అయినా IP మారకుండా ఉండాలి. sslip.io పేరు, calls రెండూ ఈ IP మీద ఆధారపడతాయి.

1. EC2 > ఎడమ menu **Elastic IPs** > **Allocate Elastic IP address** > **Allocate**.
2. అది ఎంచుకుని **Actions** > **Associate Elastic IP address** > Instance: `inchat` > **Associate**.
3. ఆ IP ని రాసుకోండి, ఉదాహరణకు `13.233.10.20`.

ఖర్చు: public IPv4 కి గంటకి $0.005, అంటే నెలకి సుమారు $3.65. Credits నుండి కట్ అవుతుంది.

ఈ guide లో ఉదాహరణ IP `13.233.10.20`. మీ నిజమైన IP వాడండి. address లో చుక్కలు బదులు dashes: `13-233-10-20.sslip.io`.

## 6. S3 bucket (photos, reels, voice, files)

1. Search లో **S3** > **Create bucket**.
2. Region: **Asia Pacific (Mumbai) ap-south-1**.
3. Bucket name: `inchat-files-` తో మొదలుపెట్టి కొన్ని random అంకెలు, ఉదాహరణకు `inchat-files-48213`. అక్షరాలు, అంకెలు, `-` మాత్రమే (చుక్కలు వద్దు). ఈ పేరు రాసుకోండి.
4. Object Ownership: **ACLs disabled**.
5. **Block all public access**: ఆన్ లోనే ఉంచండి (నాలుగు boxes tick). Bucket private గా ఉండాలి.
6. Versioning: Disable. **Create bucket**.
7. Bucket ని ఓపెన్ చేసి **Permissions** > **Cross-origin resource sharing (CORS)** > **Edit** > ఇది paste చేసి **Save changes**:

```json
[
  {
    "AllowedHeaders": ["Content-Type", "x-amz-server-side-encryption"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedOrigins": [
      "https://13-233-10-20.sslip.io",
      "https://barth-in-chat-app.vercel.app",
      "http://localhost:5173"
    ],
    "ExposeHeaders": [],
    "MaxAgeSeconds": 3000
  }
]
```

మొదటి origin లో మీ నిజమైన address రాయండి. చివర `/` వద్దు. Browser నేరుగా bucket కి PUT చేస్తుంది, ఈ rule లేకపోతే upload లు fail అవుతాయి.
8. అదే bucket లో **Management** > **Lifecycle rules** > **Create lifecycle rule**: పేరు `abort-unfinished-uploads`, **Apply to all objects**, **Delete incomplete multipart uploads** tick చేసి **1** day. ఆగిపోయిన పెద్ద uploads ముక్కలు ఒక రోజు తర్వాత తొలగిపోతాయి, వాటికి డబ్బు కట్ కాదు.

## 7. IAM user (ఈ ఒక్క bucket కి మాత్రమే అనుమతి)

App కి మీ account మొత్తం కాదు, ఈ bucket మాత్రమే ఇవ్వాలి.

1. Search లో **IAM** > **Policies** > **Create policy** > **JSON** tab. కింది దాన్ని paste చేసి, `inchat-files-48213` బదులు మీ bucket పేరు రాయండి:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListThisBucket",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::inchat-files-48213"
    },
    {
      "Sid": "FilesInThisBucket",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"],
      "Resource": "arn:aws:s3:::inchat-files-48213/*"
    }
  ]
}
```

   `s3:ListBucket` ఉండాలి. అది లేకపోతే లేని file కి 404 బదులు 403 వస్తుంది, పాత files కి fallback పని చేయదు.

   పెద్ద files (6 MB పైన) ముక్కలుగా, ఒకేసారి నాలుగు ముక్కలు upload అవుతాయి, ఆగిన చోటి నుండి కొనసాగుతాయి. దానికి `s3:ListMultipartUploadParts`, `s3:AbortMultipartUpload` ఉండాలి. అవి లేకపోతే server దాన్ని గుర్తించి (log లో "Uploads in parts are off"), పాత పద్ధతిలో ఒకే PUT తో పంపుతుంది. ఏమీ పాడవదు, కానీ వేగం పెరగదు. Policy మార్చిన 5 నిమిషాలలో server మళ్ళీ చూసుకుంటుంది.
2. Name: `inchat-bucket-only` > **Create policy**.
3. IAM > **Users** > **Create user**: పేరు `inchat-app`. "Provide user access to the AWS Management Console" tick చేయకండి. **Next** > **Attach policies directly** > `inchat-bucket-only` ఎంచుకోండి > **Create user**.
4. ఆ user ని ఓపెన్ చేసి **Security credentials** > **Create access key** > use case **Application running outside AWS** > **Create access key**.
5. **Access key ID** మరియు **Secret access key** ఇప్పుడే copy చేయండి. Secret మళ్ళీ చూపించరు. వీటిని server `.env` లో మాత్రమే పెట్టండి.

## 8. Server లోకి login

Windows PowerShell లో, key file ఉన్న folder లో:

```powershell
icacls .\inchat-key.pem /inheritance:r
icacls .\inchat-key.pem /grant:r "$($env:USERNAME):R"
ssh -i .\inchat-key.pem ubuntu@13.233.10.20
```

మొదటిసారి `yes` టైప్ చేయండి. (`icacls` రెండు లైన్లు key file ని మీకు మాత్రమే చదివేలా చేస్తాయి. లేకపోతే ssh "permissions too open" అంటుంది.)

## 9. Docker మరియు swap install

Server లో ఈ commands run చేయండి:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker ubuntu
```

2 GB swap file (build సమయంలో memory సరిపోకపోతే server ఆగకుండా):

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

తర్వాత `exit` టైప్ చేసి మళ్ళీ `ssh` చేయండి (docker group వర్తించడానికి). చెక్: `docker compose version`.

## 10. Code తీసుకుని `.env` నింపడం

```bash
git clone https://github.com/gurava947/BarthInChatApp.git inchat
cd inchat
cp .env.aws.example .env
chmod 600 .env
nano .env
```

Repo private అయితే GitHub లో repo > Settings > **Deploy keys** లో server key add చేయండి: `ssh-keygen -t ed25519 -f ~/.ssh/inchat_deploy -N ""`, `cat ~/.ssh/inchat_deploy.pub` వచ్చిన line ని Deploy keys లో paste చేసి, `git clone git@github.com:gurava947/BarthInChatApp.git inchat` వాడండి.

`nano` లో save: `Ctrl+O`, Enter, `Ctrl+X`. Random secret కావాలంటే: `openssl rand -hex 24`.

| Name | ఏం రాయాలి |
| --- | --- |
| `SITE_ADDRESS` | `13-233-10-20.sslip.io` (మీ IP, dashes తో) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Vercel లో ఉన్న అవే రెండు విలువలు. Supabase > Project Settings > API. **Publishable key మాత్రమే**, secret key కాదు |
| `POSTGRES_USER`, `POSTGRES_DB` | `inchat` |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` ఇచ్చిన విలువ (అక్షరాలు, అంకెలు మాత్రమే) |
| `INCHAT_REALTIME_SECRET`, `INCHAT_HEALTH_TOKEN` | రెండింటికీ వేర్వేరుగా `openssl rand -hex 24` |
| `S3_BUCKET` | మీ bucket పేరు |
| `S3_REGION` | `ap-south-1` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | step 7 లో copy చేసినవి |
| `S3_ENDPOINT` | ఖాళీగా వదలండి (AWS S3 కి). Cloudflare R2 లాంటి వేరే service కి మాత్రమే |
| `TURN_HOST` | `SITE_ADDRESS` తో సమానం |
| `TURN_SECRET` | `openssl rand -hex 24` |
| `TURN_EXTERNAL_IP` | Elastic IP (`13.233.10.20`) |
| `GIPHY_KEY`, `MAX_UPLOAD_MB` | ఐచ్ఛికం |
| `BLOB_READ_WRITE_TOKEN` | ఐచ్ఛికం. Vercel Blob లో ఇంకా ఉన్న పాత files చూపించడానికి. దాని transfer quota అయిపోయింది, కాబట్టి వద్దనుకుంటే ఖాళీగా వదలండి |

TURN విలువలు ఖాళీగా ఉంటే coturn ఆగిపోతుంది. Calls కి అవి అవసరం.

## 11. Start

```bash
docker compose up -d --build
docker compose ps
```

మొదటి build కి 5 నుండి 10 నిమిషాలు పడుతుంది. `docker compose ps` లో ఐదు services (app, postgres, valkey, coturn, caddy) running గా ఉండాలి. Logs: `docker compose logs -f app` (బయటకు రావడానికి `Ctrl+C`).

చెక్:

```bash
curl -s https://13-233-10-20.sslip.io/api/health
```

జవాబులో `"media":"s3"` ఉంటే bucket కనెక్ట్ అయింది. తర్వాత ఫోన్ లో, PC లో `https://13-233-10-20.sslip.io` ఓపెన్ చేయండి.

Certificate Caddy తనే తీసుకుంటుంది (మొదటి request కి 1 నుండి 2 నిమిషాలు పడొచ్చు). Let's Encrypt sslip.io కి limit పెడితే Caddy ZeroSSL కి మారుతుంది.

### Calls over TLS (port 5349): checklist

కొన్ని office, mobile networks 3478 ని ఆపేస్తాయి. అప్పుడు calls TLS తో 5349 (`turns:`) ద్వారా వెళ్తాయి. దానికి coturn, `SITE_ADDRESS` కోసం Caddy తీసుకున్న certificate వాడుతుంది.

1. **Security group:** EC2 > Security Groups > `inchat-sg` > **Edit inbound rules**: Custom TCP, **5349**, Anywhere (0.0.0.0/0).
2. **Server `.env`:** `TURN_SECRET` (`openssl rand -hex 24`), `TURN_HOST` (`SITE_ADDRESS` తో సమానం), `TURN_EXTERNAL_IP` నిండి ఉండాలి.
3. **Start:** కొత్త code తో `docker compose up -d --build` (step 11 లేదా 15). Site `https://` లో తెరుచుకున్నాక ఒకసారి `docker compose restart coturn`. Certificate రాక ముందే coturn మొదలైతే 5349 ఆన్ కాదు.
4. **Certificate renewal:** Caddy certificate ని తనే కొత్తది చేస్తుంది. coturn దాన్ని మళ్ళీ చదవడానికి `crontab -e` చివర ఈ లైన్ add చేయండి (`docker compose kill` వాడకండి: తర్వాత reboot లో coturn మొదలవకపోవచ్చు):

```
45 21 * * * cd /home/ubuntu/inchat && docker compose exec -T coturn sh -c 'kill -USR2 1'
```

5. **Vercel:** project > Settings > Environment Variables (Production): `TURN_HOST` = అదే sslip.io పేరు, `TURN_SECRET` = server `.env` లోని అదే విలువ. రెండింటికీ **Sensitive** ఆన్ చేయండి. `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` ఉంటే తీసేయండి (code వాటిని ఇక చదవదు). తర్వాత **Redeploy**.
6. **చెక్** (server లో, మీ address తో):

```bash
openssl s_client -connect 13-233-10-20.sslip.io:5349 -servername 13-233-10-20.sslip.io </dev/null 2>/dev/null | openssl x509 -noout -subject -enddate
```

`subject` లో మీ sslip.io పేరు, `notAfter` లో రాబోయే తేదీ కనిపించాలి. ఏమీ రాకపోతే `docker compose logs coturn` చూడండి. coturn చదివే file `caddy_data` volume లో `caddy/certificates/acme-v02.api.letsencrypt.org-directory/<TURN_HOST>/<TURN_HOST>.crt` (మరియు `.key`). ఏ folder లో ఉందో చూడటానికి: `docker compose exec caddy sh -c 'ls /data/caddy/certificates/*/'`. అది `acme.zerossl.com-v2-dv90` లో ఉంటే `.env` లో `TURN_CERT_ISSUER=acme.zerossl.com-v2-dv90` రాసి `docker compose up -d`.

## 12. Supabase redirect URL

Google, Microsoft, email links కొత్త address కి తిరిగి రావాలి.

1. Supabase dashboard > **Authentication** > **URL Configuration**.
2. **Redirect URLs** లో add: `https://13-233-10-20.sslip.io/**`
3. **Site URL** ని కొత్త address కి మార్చేది, అందరినీ మార్చేటప్పుడు మాత్రమే.

## 13. Neon నుండి data తీసుకురావడం

Vercel app Neon database వాడుతోంది. AWS లో కొత్త Postgres ఖాళీగా ఉంటుంది. Data కావాలంటే:

1. Neon dashboard లో connection string copy చేయండి, Postgres version కూడా చూడండి.
2. Server లో (Neon version 17 అయితే `postgres:17`, లేకపోతే ఆ version):

```bash
read -rs NEON_URL
export NEON_URL
docker run --rm -e NEON_URL postgres:17 sh -c 'pg_dump "$NEON_URL" --schema=inchat --no-owner --no-privileges' > ~/neon.sql
unset NEON_URL
ls -l ~/neon.sql
```

   `read -rs` తర్వాత connection string paste చేసి Enter నొక్కండి (screen లో కనిపించదు). Schema పేరు తెలియకపోతే: `docker run --rm -e NEON_URL postgres:17 sh -c 'psql "$NEON_URL" -c "\dn"'`.
3. App ఆపి, పాత schema తీసేసి, restore చేయండి:

```bash
cd ~/inchat
docker compose stop app
docker compose exec -T postgres psql -U inchat -d inchat -c "DROP SCHEMA IF EXISTS inchat CASCADE;"
docker compose exec -T postgres psql -U inchat -d inchat < ~/neon.sql
docker compose start app
rm ~/neon.sql
```

   `transaction_timeout` గురించి ఒక error వస్తే అది పర్లేదు (పాత Postgres కి ఆ setting తెలియదు).
4. Vercel లో, AWS లో రెండింటిలోనూ ఒకేసారి chat చేయకండి. రెండూ వేర్వేరు database లు, messages రెండు చోట్ల చీలిపోతాయి. Dump తీసుకున్నాక అందరినీ కొత్త address కి మార్చండి.

పాత photos, reels (Vercel Blob లో ఉన్నవి) ఇంకా Blob లోనే ఉంటాయి. Blob quota వచ్చేవరకు అవి చూపించవు. కొత్తవి S3 లోకి వెళ్తాయి.

## 14. రోజూ backup

1. AWS CLI install:

```bash
sudo snap install aws-cli --classic
cd ~/inchat
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh
```

   చివర `backed up inchat-....sql.gz` అని రావాలి. File bucket లో `backups/` folder లో ఉంటుంది.
2. రోజూ రాత్రి 3:00 (IST) కి: `crontab -e` > చివర ఈ లైన్ add చేయండి (server సమయం UTC, 21:30 UTC అంటే 3:00 IST):

```
30 21 * * * /home/ubuntu/inchat/scripts/backup-db.sh >> /home/ubuntu/backup.log 2>&1
```

3. Backup నుండి restore:

```bash
cd ~/inchat
export AWS_ACCESS_KEY_ID=$(grep ^S3_ACCESS_KEY_ID= .env | cut -d= -f2-)
export AWS_SECRET_ACCESS_KEY=$(grep ^S3_SECRET_ACCESS_KEY= .env | cut -d= -f2-)
export AWS_DEFAULT_REGION=ap-south-1
aws s3 ls s3://inchat-files-48213/backups/
aws s3 cp s3://inchat-files-48213/backups/<file పేరు>.sql.gz /tmp/restore.sql.gz
docker compose stop app
docker compose exec -T postgres psql -U inchat -d inchat -c "DROP SCHEMA IF EXISTS inchat CASCADE;"
gunzip -c /tmp/restore.sql.gz | docker compose exec -T postgres psql -U inchat -d inchat
docker compose start app
rm /tmp/restore.sql.gz
```

## 15. Update చేయడం

Code మారినప్పుడు server లో:

```bash
cd ~/inchat
git pull
docker compose up -d --build
```

App container మళ్ళీ మొదలయ్యే వరకు 1 నిమిషం site ఆగుతుంది.

GitHub Actions తో (`.github/workflows/deploy-aws.yml`, main కి push చేసిన ప్రతిసారీ దానంతట అదే నడుస్తుంది; చేత్తో అయితే Actions tab > **Deploy to AWS** > Run workflow): repo Settings > Secrets and variables > Actions లో `EC2_HOST`, `EC2_USER` (`ubuntu`), `EC2_SSH_KEY` (private key లోని text) add చేయాలి. GitHub IP లు మారుతూ ఉంటాయి కాబట్టి దీనికి SSH port 22 అందరికీ తెరవాలి. 20 మందికి అది అవసరం లేదు: పైన manual commands చాలు.

## 16. Credits తర్వాత ఖర్చు (సుమారు, నెలకి)

| Item | ధర |
| --- | --- |
| EC2 t3.small (Mumbai) | $16 నుండి $17 |
| EC2 t4g.small (Arm) | $13 నుండి $14 |
| Disk 20 GB gp3 | $2 |
| Elastic IP (public IPv4) | $3.65 |
| S3 (కొన్ని GB) | $1 లోపు |
| Internet కి వెళ్ళే data | మొదటి 100 GB ఉచితం, తర్వాత GB కి సుమారు $0.11 |
| Route 53 (వాడటం లేదు) | $0.50 hosted zone కి. sslip.io లేదా Cloudflare DNS వాడితే అవసరం లేదు |
| **మొత్తం** | **t3.small తో సుమారు $22 నుండి $25, t4g.small తో $19 నుండి $21** |

Free plan credits అయిపోయినప్పుడు లేదా 6 నెలలు దాటినప్పుడు ఏమవుతుందో AWS నిబంధనల్లో చూడండి. సాధారణంగా Paid plan కి upgrade చేయకపోతే account మూసేస్తారు. ముందే నిర్ణయించుకోండి.

## 17. సమస్యలు వస్తే

| సమస్య | ఏం చేయాలి |
| --- | --- |
| Site తెరుచుకోదు | Security group లో 80, 443 ఉన్నాయా చూడండి. `docker compose logs caddy` |
| Certificate error | 1 నుండి 2 నిమిషాలు ఆగండి. `SITE_ADDRESS` లో చుక్కలు కాకుండా dashes ఉన్నాయా చూడండి |
| Photos, reels upload కావు | CORS లో origin `https://13-233-10-20.sslip.io` సరిగ్గా (చివర `/` లేకుండా) ఉందా. `/api/health` లో `"media":"s3"` ఉందా. `docker compose logs app` |
| File లోడ్ కాదు (403) | IAM policy లో `s3:ListBucket`, `GetObject` ఉన్నాయా. Bucket పేరు, region `.env` లో సరిగ్గా ఉన్నాయా |
| Calls connect కావు (mobile data లో) | UDP 3478, UDP 49152-65535, TCP 3478, TCP 5349 తెరిచారా. `TURN_EXTERNAL_IP` = Elastic IP. `docker compose logs coturn` |
| Memory అయిపోతోంది | `free -m`, `docker stats --no-stream`. Swap ఉందా (step 9) |
| `.env` లో ఏదో మరచిపోయారు | `docker compose config` warnings లో పేరు చూపిస్తుంది. ఈ command output లో secrets కనిపిస్తాయి: ఎవరికీ పంపకండి |
| Key leak అయింది | IAM > Users > `inchat-app` > Security credentials లో పాత key delete, కొత్తది create. `.env` మార్చి `docker compose up -d` |

## భద్రత నియమాలు

1. `.env`, `inchat-key.pem`, access keys ఎక్కడా share చేయకండి. GitHub లో commit చేయకండి.
2. SSH port 22 మీ IP కి మాత్రమే ఉంచండి.
3. నెలకి ఒకసారి: `sudo apt-get update && sudo apt-get upgrade -y`, తర్వాత `sudo reboot`.
4. Billing page ని వారానికి ఒకసారి చూడండి.

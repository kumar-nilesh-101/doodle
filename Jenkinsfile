pipeline {
  agent any

  options {
    timestamps()
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '20'))
  }

  triggers {
    pollSCM('H/5 * * * *')
  }

  environment {
    IMAGE = 'localhost:5000/doodle'
    RUNNER_IMAGE = 'localhost:5000/doodle-runner'
    DEPLOY_HOST = 'nilesh@host.docker.internal'
  }

  stages {
    stage('Build runner') {
      steps {
        script {
          env.TAG = sh(returnStdout: true, script: 'git rev-parse --short=12 HEAD').trim()
        }
        sh 'docker build --pull -t "$RUNNER_IMAGE:$TAG" -t "$RUNNER_IMAGE:latest" -f apps/runner/Dockerfile .'
      }
    }

    stage('Test') {
      // The runner image has Node, the JDK, Go and the debug adapters, so every test runs:
      // content, API (against a throwaway Postgres), runner, debugger and the LLD references.
      steps {
        script {
          // A throwaway Postgres for the API tests; the tests run inside the runner image.
          docker.image('postgres:17-alpine').withRun('-e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=doodle_test') { pg ->
            docker.image("${env.RUNNER_IMAGE}:${env.TAG}").inside("--link ${pg.id}:pg -u root -e HOME=/tmp -e npm_config_cache=/tmp/.npm -e DATABASE_URL_TEST=postgres://postgres@pg:5432/doodle_test --entrypoint=") {
              sh '''
                until nc -z pg 5432; do sleep 1; done
                npm ci --no-audit --no-fund
                npm run typecheck
                npm run content:check
                npm run catalog -- --check
                npx vitest run
                npm run verify:lld
              '''
            }
          }
        }
      }
    }

    stage('Build app') {
      steps {
        sh 'docker build --pull -t "$IMAGE:$TAG" -t "$IMAGE:latest" .'
      }
    }

    stage('Push') {
      when { branch 'main' }
      steps {
        // Keep the registry login out of the persistent jenkins_home.
        withEnv(["DOCKER_CONFIG=${env.WORKSPACE_TMP}/docker"]) {
          withCredentials([usernamePassword(credentialsId: 'registry-creds',
                                            usernameVariable: 'REG_USER',
                                            passwordVariable: 'REG_PASS')]) {
            sh '''
              echo "$REG_PASS" | docker login localhost:5000 -u "$REG_USER" --password-stdin
              docker push "$IMAGE:$TAG"
              docker push "$IMAGE:latest"
              docker push "$RUNNER_IMAGE:$TAG"
              docker push "$RUNNER_IMAGE:latest"
              docker logout localhost:5000
            '''
          }
        }
      }
    }

    stage('Deploy') {
      when { branch 'main' }
      steps {
        // The key is restricted on the host to ci-deploy.sh, which takes "<app> <tag>".
        sshagent(credentials: ['deploy-ssh']) {
          sh 'ssh -o StrictHostKeyChecking=accept-new "$DEPLOY_HOST" "doodle $TAG"'
        }
      }
    }
  }

  post {
    always {
      sh 'docker image prune -f || true'
    }
  }
}

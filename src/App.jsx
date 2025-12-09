import React, { useState, useEffect, useRef } from 'react'
import { auth, db } from './firebase'
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut,
  onAuthStateChanged,
  updateProfile 
} from 'firebase/auth'
import { 
  ref, 
  push, 
  onValue, 
  serverTimestamp,
  query,
  orderByChild,
  set,
  get,
  update,
  remove 
} from 'firebase/database'

function App() {
  const [user, setUser] = useState(null)
  const [users, setUsers] = useState([])
  const [currentChat, setCurrentChat] = useState(null)
  const [messages, setMessages] = useState([])
  const [newMessage, setNewMessage] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const messagesEndRef = useRef(null)

  // 🔥 Écouter l'état d'authentification
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        setUser(currentUser)
        
        // Mettre à jour le profil utilisateur
        await updateUserInDatabase(currentUser)
        
        // Configurer le statut en ligne
        setupOnlineStatus(currentUser)
        
        // Charger les utilisateurs
        loadUsers()
        
        // Charger les chats de l'utilisateur
        loadUserChats(currentUser.uid)
      } else {
        setUser(null)
        setCurrentChat(null)
        setMessages([])
        setUsers([])
      }
    })

    return () => unsubscribe()
  }, [])

  // Mettre à jour l'utilisateur dans la base de données
  const updateUserInDatabase = async (user) => {
    try {
      const userRef = ref(db, `users/${user.uid}`)
      await set(userRef, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
        photoURL: user.photoURL || '',
        lastSeen: serverTimestamp(),
        online: true
      })
    } catch (error) {
      console.error('Erreur mise à jour utilisateur:', error)
    }
  }

  // Configurer le statut en ligne
  const setupOnlineStatus = (user) => {
    const userRef = ref(db, `users/${user.uid}`)
    const userStatusRef = ref(db, '.info/connected')
    
    onValue(userStatusRef, async (snapshot) => {
      if (snapshot.val() === false) return
      
      // Utilisateur connecté
      await update(userRef, {
        online: true,
        lastSeen: serverTimestamp()
      })
      
      // Quand la connexion est perdue
      return () => {
        update(userRef, {
          online: false,
          lastSeen: serverTimestamp()
        })
      }
    })
  }

  // Charger tous les utilisateurs
  const loadUsers = () => {
    const usersRef = ref(db, 'users')
    
    const unsubscribe = onValue(usersRef, (snapshot) => {
      const data = snapshot.val()
      if (data) {
        const usersArray = Object.entries(data)
          .map(([id, userData]) => ({
            id,
            ...userData
          }))
          .filter(userData => userData.uid !== auth.currentUser?.uid)
          .sort((a, b) => {
            if (a.online && !b.online) return -1
            if (!a.online && b.online) return 1
            return 0
          })
        
        setUsers(usersArray)
      }
    })

    return unsubscribe
  }

  // Charger les chats de l'utilisateur
  const loadUserChats = (userId) => {
    const userChatsRef = ref(db, `userChats/${userId}`)
    
    onValue(userChatsRef, (snapshot) => {
      const chats = snapshot.val()
      // Nous pourrions stocker les chats ici pour un historique
    })
  }

  // Démarrer ou rejoindre un chat
  const startChat = async (otherUser) => {
    if (!user || !otherUser) return
    
    try {
      setLoading(true)
      
      // Créer un ID de chat unique
      const chatId = [user.uid, otherUser.id].sort().join('_')
      
      // Vérifier si le chat existe
      const chatRef = ref(db, `chats/${chatId}`)
      const chatSnap = await get(chatRef)
      
      if (!chatSnap.exists()) {
        // Créer un nouveau chat
        await set(chatRef, {
          id: chatId,
          participants: {
            [user.uid]: true,
            [otherUser.id]: true
          },
          participantsInfo: {
            [user.uid]: {
              uid: user.uid,
              displayName: user.displayName || user.email.split('@')[0],
              email: user.email
            },
            [otherUser.id]: {
              uid: otherUser.id,
              displayName: otherUser.displayName || otherUser.email?.split('@')[0],
              email: otherUser.email
            }
          },
          lastMessage: '',
          lastMessageTime: serverTimestamp(),
          createdAt: serverTimestamp(),
          unreadCount: {
            [user.uid]: 0,
            [otherUser.id]: 0
          }
        })
        
        // Ajouter aux chats utilisateur
        await set(ref(db, `userChats/${user.uid}/${chatId}`), true)
        await set(ref(db, `userChats/${otherUser.id}/${chatId}`), true)
      }
      
      // Définir le chat actuel
      setCurrentChat({
        id: chatId,
        otherUser: otherUser
      })
      
      // Charger les messages
      loadMessages(chatId)
      
      // Réinitialiser le compteur de messages non lus
      await update(ref(db, `chats/${chatId}/unreadCount/${user.uid}`), 0)
      
      setError('')
    } catch (error) {
      console.error('Erreur démarrage chat:', error)
      setError('Impossible de démarrer la conversation')
    } finally {
      setLoading(false)
    }
  }

  // Charger les messages d'un chat
  const loadMessages = (chatId) => {
    const messagesRef = ref(db, `messages/${chatId}`)
    const messagesQuery = query(messagesRef, orderByChild('timestamp'))
    
    const unsubscribe = onValue(messagesQuery, (snapshot) => {
      const data = snapshot.val()
      if (data) {
        const messagesArray = Object.entries(data)
          .map(([id, msg]) => ({
            id,
            ...msg,
            timestamp: msg.timestamp || Date.now()
          }))
          .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
        
        setMessages(messagesArray)
        
        // Marquer les messages comme lus
        markMessagesAsRead(chatId, messagesArray)
        
        // Faire défiler vers le bas
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
        }, 100)
      } else {
        setMessages([])
      }
    })

    return unsubscribe
  }

  // Marquer les messages comme lus
  const markMessagesAsRead = async (chatId, messages) => {
    if (!user) return
    
    const unreadMessages = messages.filter(msg => 
      msg.senderId !== user.uid && !msg.read
    )
    
    if (unreadMessages.length > 0) {
      const updates = {}
      unreadMessages.forEach(msg => {
        updates[`messages/${chatId}/${msg.id}/read`] = true
        updates[`messages/${chatId}/${msg.id}/readAt`] = serverTimestamp()
      })
      
      try {
        await update(ref(db), updates)
      } catch (error) {
        console.error('Erreur marquage lu:', error)
      }
    }
  }

  // Envoyer un message
  const sendMessage = async (e) => {
    e.preventDefault()
    
    if (!newMessage.trim() || !user || !currentChat) {
      setError('Message vide ou chat non sélectionné')
      return
    }

    try {
      const chatId = currentChat.id
      const messageId = push(ref(db, `messages/${chatId}`)).key
      const otherUserId = currentChat.otherUser.id
      
      const messageData = {
        id: messageId,
        text: newMessage.trim(),
        senderId: user.uid,
        senderName: user.displayName || user.email.split('@')[0],
        timestamp: serverTimestamp(),
        read: false,
        chatId: chatId
      }

      // Envoyer le message
      await set(ref(db, `messages/${chatId}/${messageId}`), messageData)
      
      // Mettre à jour le dernier message
      await update(ref(db, `chats/${chatId}`), {
        lastMessage: newMessage.trim(),
        lastMessageTime: serverTimestamp(),
        [`unreadCount/${otherUserId}`]: serverTimestamp() // Incrémenter le compteur
      })

      setNewMessage('')
      setError('')
      
    } catch (error) {
      console.error('Erreur envoi message:', error)
      setError('Erreur lors de l\'envoi')
    }
  }

  // Supprimer un message
  const deleteMessage = async (messageId) => {
    if (!user || !currentChat) return
    
    if (window.confirm('Supprimer ce message ?')) {
      try {
        await remove(ref(db, `messages/${currentChat.id}/${messageId}`))
      } catch (error) {
        console.error('Erreur suppression:', error)
      }
    }
  }

  // Gérer l'authentification
  const handleAuth = async (e) => {
    e.preventDefault()
    setError('')
    
    if (!email || !password || (isRegistering && !displayName)) {
      setError('Veuillez remplir tous les champs')
      return
    }

    try {
      setLoading(true)
      if (isRegistering) {
        // Inscription
        const userCredential = await createUserWithEmailAndPassword(auth, email, password)
        
        // Mettre à jour le profil
        await updateProfile(userCredential.user, {
          displayName: displayName
        })
        
        setDisplayName('')
      } else {
        // Connexion
        await signInWithEmailAndPassword(auth, email, password)
      }
      
      setEmail('')
      setPassword('')
    } catch (error) {
      console.error('Erreur auth:', error.code)
      switch (error.code) {
        case 'auth/email-already-in-use':
          setError('Email déjà utilisé')
          break
        case 'auth/invalid-email':
          setError('Email invalide')
          break
        case 'auth/user-not-found':
          setError('Utilisateur non trouvé')
          break
        case 'auth/wrong-password':
          setError('Mot de passe incorrect')
          break
        case 'auth/weak-password':
          setError('Mot de passe trop faible (6+ caractères)')
          break
        default:
          setError(`Erreur: ${error.message}`)
      }
    } finally {
      setLoading(false)
    }
  }

  // Déconnexion
  const handleLogout = async () => {
    try {
      // Marquer comme hors ligne
      if (user) {
        await update(ref(db, `users/${user.uid}`), {
          online: false,
          lastSeen: serverTimestamp()
        })
      }
      
      await signOut(auth)
    } catch (error) {
      console.error('Erreur déconnexion:', error)
      setError('Erreur déconnexion')
    }
  }

  // Filtrer les utilisateurs par recherche
  const filteredUsers = users.filter(user =>
    user.displayName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    user.email?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  // Formater l'heure
  const formatTime = (timestamp) => {
    if (!timestamp) return ''
    const date = new Date(timestamp)
    return date.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
  }

  // Formater la date relative
  const formatRelativeTime = (timestamp) => {
    if (!timestamp) return ''
    const date = new Date(timestamp)
    const now = new Date()
    const diffMs = now - date
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    const diffDays = Math.floor(diffMs / 86400000)

    if (diffMins < 1) return 'À l\'instant'
    if (diffMins < 60) return `${diffMins} min`
    if (diffHours < 24) return `${diffHours} h`
    if (diffDays < 7) return `${diffDays} j`
    return date.toLocaleDateString('fr-FR')
  }

  if (loading && !user) {
    return (
      <div className="loading">
        <div className="spinner"></div>
        <p>Chargement...</p>
      </div>
    )
  }

  return (
    <div className="app">
      {!user ? (
        // Page d'authentification
        <div className="auth-page">
          <div className="auth-container">
            <div className="auth-header">
              <h1>💬 Chat Privé</h1>
              <p>Messagerie sécurisée en temps réel</p>
            </div>
            
            <div className="auth-card">
              <h2>{isRegistering ? 'Créer un compte' : 'Connexion'}</h2>
              
              {error && <div className="error">{error}</div>}
              
              <form onSubmit={handleAuth} className="auth-form">
                {isRegistering && (
                  <div className="form-group">
                    <label>Nom d'affichage</label>
                    <input
                      type="text"
                      placeholder="Votre nom"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                  </div>
                )}
                
                <div className="form-group">
                  <label>Email</label>
                  <input
                    type="email"
                    placeholder="exemple@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                
                <div className="form-group">
                  <label>Mot de passe</label>
                  <input
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength="6"
                  />
                </div>
                
                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? 'Chargement...' : (isRegistering ? 'S\'inscrire' : 'Se connecter')}
                </button>
              </form>
              
              <div className="auth-footer">
                <button
                  type="button"
                  onClick={() => {
                    setIsRegistering(!isRegistering)
                    setError('')
                  }}
                  className="btn-link"
                >
                  {isRegistering ? 'Déjà un compte ? Se connecter' : 'Pas de compte ? S\'inscrire'}
                </button>
              </div>
            </div>
            
            <div className="app-info">
              <p><strong>Firebase Realtime Database</strong></p>
              <p>Projet: realtimechatapp-a4513</p>
              <p>Utilisateurs en ligne: {users.filter(u => u.online).length}</p>
            </div>
          </div>
        </div>
      ) : (
        // Interface principale du chat
        <div className="chat-app">
          {/* Sidebar */}
          <div className="sidebar">
            <div className="sidebar-header">
              <div className="user-info">
                <div className="avatar">
                  {user.displayName?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase()}
                </div>
                <div>
                  <h3>{user.displayName || user.email.split('@')[0]}</h3>
                  <p className="status online">● En ligne</p>
                </div>
              </div>
              <button onClick={handleLogout} className="btn-logout">
                Déconnexion
              </button>
            </div>
            
            <div className="search-box">
              <input
                type="text"
                placeholder="Rechercher un utilisateur..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            
            <div className="users-section">
              <h3>Contacts ({filteredUsers.length})</h3>
              <div className="users-list">
                {filteredUsers.length === 0 ? (
                  <div className="empty">
                    <p>Aucun utilisateur trouvé</p>
                  </div>
                ) : (
                  filteredUsers.map((otherUser) => (
                    <div
                      key={otherUser.id}
                      className={`user-item ${currentChat?.otherUser?.id === otherUser.id ? 'active' : ''}`}
                      onClick={() => startChat(otherUser)}
                    >
                      <div className="user-avatar">
                        {otherUser.displayName?.[0]?.toUpperCase() || otherUser.email?.[0]?.toUpperCase()}
                        {otherUser.online && <span className="online-dot"></span>}
                      </div>
                      <div className="user-details">
                        <div className="user-name">
                          <strong>{otherUser.displayName || otherUser.email?.split('@')[0]}</strong>
                          {otherUser.online ? (
                            <span className="badge online">En ligne</span>
                          ) : (
                            <span className="badge offline">
                              {formatRelativeTime(otherUser.lastSeen)}
                            </span>
                          )}
                        </div>
                        <p className="user-email">{otherUser.email}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          
          {/* Zone de chat */}
          <div className="chat-main">
            {currentChat ? (
              <>
                {/* En-tête du chat */}
                <div className="chat-header">
                  <div className="chat-partner">
                    <div className="partner-avatar">
                      {currentChat.otherUser.displayName?.[0]?.toUpperCase() || 
                       currentChat.otherUser.email?.[0]?.toUpperCase()}
                      {currentChat.otherUser.online && <span className="online-dot"></span>}
                    </div>
                    <div className="partner-info">
                      <h3>{currentChat.otherUser.displayName || currentChat.otherUser.email?.split('@')[0]}</h3>
                      <p className="partner-status">
                        {currentChat.otherUser.online ? 'En ligne' : 'Hors ligne'}
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Messages */}
                <div className="messages-container">
                  <div className="messages-list">
                    {messages.length === 0 ? (
                      <div className="empty-chat">
                        <div className="icon">💬</div>
                        <h4>Nouvelle conversation</h4>
                        <p>Envoyez votre premier message</p>
                      </div>
                    ) : (
                      <>
                        {messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`message ${msg.senderId === user.uid ? 'sent' : 'received'}`}
                            onDoubleClick={() => msg.senderId === user.uid && deleteMessage(msg.id)}
                          >
                            <div className="message-content">
                              <div className="message-text">{msg.text}</div>
                              <div className="message-meta">
                                <span className="time">{formatTime(msg.timestamp)}</span>
                                {msg.senderId === user.uid && (
                                  <span className="status">
                                    {msg.read ? '✓✓' : '✓'}
                                  </span>
                                )}
                              </div>
                            </div>
                            {msg.senderId !== user.uid && (
                              <div className="message-sender">
                                {msg.senderName}
                              </div>
                            )}
                          </div>
                        ))}
                        <div ref={messagesEndRef} />
                      </>
                    )}
                  </div>
                </div>
                
                {/* Input message */}
                <form onSubmit={sendMessage} className="message-input">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder={`Écrivez à ${currentChat.otherUser.displayName || currentChat.otherUser.email?.split('@')[0]}...`}
                    disabled={loading}
                  />
                  <button type="submit" disabled={!newMessage.trim() || loading}>
                    Envoyer
                  </button>
                </form>
              </>
            ) : (
              // Aucun chat sélectionné
              <div className="no-chat">
                <div className="welcome">
                  <h2>💬 Bienvenue dans le Chat Privé</h2>
                  <p>Sélectionnez un contact pour commencer à discuter</p>
                  
                  <div className="stats">
                    <div className="stat">
                      <div className="stat-number">{users.length}</div>
                      <div className="stat-label">Utilisateurs</div>
                    </div>
                    <div className="stat">
                      <div className="stat-number">{users.filter(u => u.online).length}</div>
                      <div className="stat-label">En ligne</div>
                    </div>
                    <div className="stat">
                      <div className="stat-number">0</div>
                      <div className="stat-label">Messages</div>
                    </div>
                  </div>
                  
                  <div className="features">
                    <div className="feature">
                      <span>🔒</span>
                      <span>Messages chiffrés</span>
                    </div>
                    <div className="feature">
                      <span>⚡</span>
                      <span>Temps réel</span>
                    </div>
                    <div className="feature">
                      <span>👥</span>
                      <span>Chat privé</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default App